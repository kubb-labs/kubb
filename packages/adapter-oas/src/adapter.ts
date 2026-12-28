import { defaultSchemaOptions, escapePointerToken, getExternalDocs, isReference, memo, pickExtensions, pickStrings, SCHEMA_REF_PREFIX } from '@internals/utils'
import { ast, createRefs, defineExtension, Diagnostics, macroCamelCasePathParams, macroRootEnums } from '@kubb/kit'
import type { AdapterContext, Refs, SchemaNames } from '@kubb/kit'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { createRules } from './rules.ts'
import { upgradeDocument, validateDocument, validateDocumentInWorker } from './load/normalize.ts'
import { getSchemas, type GetSchemasResult } from './model/components.ts'
import { toAuthSchemes } from './model/security.ts'
import { resolveBaseUrl, toInputServers } from './model/server.ts'
import { toInputTags } from './model/tag.ts'
import { isLegacyDocument } from './oas.ts'
import { getOperations, parseOperation } from './operation.ts'
import { buildDiscriminatorChildMap, patchDiscriminatorNode } from './propagate.ts'
import type { DiscriminatorTarget } from './propagate.ts'
import type { AdapterOas, Document, SchemaObject } from './types.ts'

/**
 * The `name` of `@kubb/adapter-oas`, used to identify this adapter in a Kubb config.
 */
export const adapterOasName = 'oas' satisfies AdapterOas['name']

type SpecContext = Pick<AdapterContext<AdapterOas>, 'document' | 'options'>

type Components = GetSchemasResult & { refs: Refs; names: SchemaNames }

const componentsByDocument = new WeakMap<SpecContext['document'], Components>()

// Kit asks for the names before `parse` runs, so both share one result.
function getComponents({ document, options }: SpecContext): Components {
  return memo(componentsByDocument, document, () => {
    const refs = createRefs(document.value)
    const components = getSchemas(document.value, options, refs)
    const { renames } = components
    // Every schema under `components.schemas` gets a declaration of its own, under its key or the name in `renames`.
    const names: SchemaNames = {
      get: (ref) => renames.get(ref),
      has: (ref) => ref.startsWith(SCHEMA_REF_PREFIX) || renames.has(ref),
      getRef: (name) => `${SCHEMA_REF_PREFIX}${escapePointerToken(name)}`,
    }

    return { ...components, refs, names }
  })
}

function parseInput({ schemas, ...context }: SpecContext & Pick<AdapterContext, 'schemas'>): Partial<ast.InputNode> {
  const {
    options,
    document: { value: document },
  } = context
  const { contentType, server, discriminator } = options
  const { schemas: components, pointers, refs } = getComponents(context)
  const schemaNodes = Object.entries(components).flatMap(([name, schema]) => {
    const ref = ast.schema.narrow(schemas.add({ name, schema, pointer: pointers.get(name) }), 'ref')
    return ref?.schema ?? []
  })

  const operations = getOperations(document, refs).map((operation) =>
    parseOperation({ operation, document, refs, contentType, options, parseSchema: schemas.parse }),
  )

  // A schema that is only a `$ref`, by its name and the name of its target.
  const aliases = new Map(
    schemaNodes.flatMap(({ name, type }) => {
      const schema = components[name!]
      return type === 'ref' && isReference(schema) ? [[name!, ast.ref.getName(schema.$ref)] as const] : []
    }),
  )
  const discriminatorParents = discriminator === 'propagate' ? schemaNodes.filter(({ name }) => isDiscriminatorParent(components[name!])) : []

  const input = ast.factory.createInput({
    operations,
    schemas: schemaNodes,
    meta: toInputMeta({ document, server, authSchemes: toAuthSchemes(document.components?.securitySchemes, refs) }),
  })
  const node = ast.macro.apply(input, getMacros(options))

  // The enums are out by now, so one that an alias copies or a discriminator replaces keeps its place in the output.
  return { ...node, schemas: resolveSchemaNodes({ schemas: node.schemas, aliases, discriminatorChildMap: buildDiscriminatorChildMap(discriminatorParents) }) }
}

function getMacros({ pathParamsCasing, enums }: Pick<AdapterOas['resolvedOptions'], 'pathParamsCasing' | 'enums'>): Array<ast.Macro> {
  return [...(pathParamsCasing === 'camelcase' ? [macroCamelCasePathParams] : []), ...(enums === 'root' ? [macroRootEnums] : [])]
}

/**
 * Returns `true` when the schema, or any schema nested in it, is a `oneOf`/`anyOf` with a discriminator,
 * such as a union declared on a property or on array `items`.
 */
function isDiscriminatorParent(schema: unknown, seen = new WeakSet<object>()): boolean {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return false
  seen.add(schema)

  const { oneOf, anyOf, discriminator } = schema as SchemaObject
  if ((oneOf ?? anyOf) && discriminator?.propertyName) return true

  return Object.values(schema).some((value) => isDiscriminatorParent(value, seen))
}

/**
 * Replaces each schema that is only a `$ref` with a copy of its target, and patches the discriminator children.
 */
function resolveSchemaNodes({
  schemas,
  aliases,
  discriminatorChildMap,
}: {
  schemas: Array<ast.SchemaNode>
  aliases: Map<string, string>
  discriminatorChildMap: Map<string, Array<DiscriminatorTarget>>
}): Array<ast.SchemaNode> {
  const nodeByName = new Map(schemas.map((node) => [node.name!, node]))
  const refTargetOf = (name: string) => {
    const ref = ast.schema.narrow(nodeByName.get(name), 'ref')?.ref
    return ref ? ast.ref.getName(ref) : undefined
  }

  // A chain of pure aliases that leads back to `name` has no target to print, so it becomes `unknown`.
  function isAliasCycle(name: string): boolean {
    const seen = new Set([name])
    for (let next = refTargetOf(name); next; next = refTargetOf(next)) {
      if (next === name) return true
      if (seen.has(next)) return false
      seen.add(next)
    }
    return false
  }

  return [...nodeByName].map(([name, node]) => {
    if (isAliasCycle(name)) return createCycleNode(name, node.pointer)
    const patches = discriminatorChildMap.get(name)
    // A discriminator child that is only an alias stays a ref, since the patch must not change the target.
    if (patches) return patches.reduce(patchDiscriminatorNode, node)
    const target = nodeByName.get(aliases.get(name) ?? '')

    return target ? { ...target, name, pointer: node.pointer } : node
  })
}

function createCycleNode(name: string, pointer: string | undefined): ast.SchemaNode {
  Diagnostics.report({
    code: Diagnostics.code.aliasCycle,
    severity: 'warning',
    message: `${name} only refers to other schemas that lead back to it, so it is resolved to unknown.`,
    help: 'Give one of the schemas in the loop a real definition, or remove the `$ref` that closes it.',
    location: { kind: 'schema', pointer: pointer ?? `#/components/schemas/${name}` },
  })

  return ast.factory.createSchema({ type: 'unknown', name, pointer })
}

function toInfoMeta(info: Document['info']) {
  return {
    title: info?.title,
    description: info?.description,
    version: info?.version,
    summary: info?.summary,
    termsOfService: info?.termsOfService,
    contact: pickStrings(info?.contact, ['name', 'url', 'email']),
    license: typeof info?.license?.name === 'string' ? { ...pickStrings(info.license, ['identifier', 'url']), name: info.license.name } : undefined,
  }
}

function toInputMeta({
  document,
  server,
  authSchemes,
}: {
  document: Document
  server: AdapterOas['resolvedOptions']['server']
  authSchemes: Array<ast.AuthScheme>
}) {
  return {
    ...toInfoMeta(document.info),
    externalDocs: getExternalDocs(document.externalDocs),
    baseURL: resolveBaseUrl({ document, server }),
    ...(server?.index !== undefined && { serverIndex: server.index }),
    servers: toInputServers(document.servers ?? []),
    ...(document.tags?.length && { tags: toInputTags(document.tags) }),
    ...(authSchemes.length && { auth: authSchemes }),
    extensions: pickExtensions(document),
  }
}

/**
 * Default Kubb adapter for OpenAPI 2.0, 3.0, 3.1, and 3.2 specifications. Reads the
 * spec from `input` (a file path, URL, inline content, or parsed object), resolves
 * the base URL, and converts every schema and operation into the universal AST that
 * every downstream plugin consumes. Set `validate: true` to also check the spec.
 *
 * Configure once on `defineConfig`. The adapter's choices (date representation,
 * integer width, server URL) apply to every plugin in the build.
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { pluginTs } from '@kubb/plugin-ts'
 *
 * export default defineConfig({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas({
 *     server: { index: 0 },
 *     discriminator: 'propagate',
 *     dateType: 'date',
 *   }),
 *   plugins: [pluginTs()],
 * })
 * ```
 */
export const adapterOas = defineExtension<AdapterOas>({
  kind: 'adapter',
  meta: { name: adapterOasName, version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  setup: ({
    validate = false,
    contentType,
    server,
    discriminator = 'preserve',
    enums = 'inline',
    pathParamsCasing,
    dateType = defaultSchemaOptions.dateType,
    integerType = defaultSchemaOptions.integerType,
    unknownType = defaultSchemaOptions.unknownType,
    enumSuffix = defaultSchemaOptions.enumSuffix,
    emptySchemaType = unknownType || defaultSchemaOptions.emptySchemaType,
  }) => ({ validate, contentType, server, discriminator, enums, pathParamsCasing, dateType, integerType, unknownType, emptySchemaType, enumSuffix }),
  match: (value) => 'openapi' in value || 'swagger' in value,
  upgrade: upgradeDocument,
  validate: ({ document, throwOnError }) => validateDocument(document.value, { throwOnError }),
  jsonSchema: (context) => ({ names: getComponents(context).names, refs: getComponents(context).refs }),
  rules: ({ document, options }) => createRules({ isLegacy: isLegacyDocument(document.value), discriminator: options.discriminator }),
  parse({ document, options, schemas, waitUntil }) {
    if (options.validate) waitUntil(validateDocumentInWorker(document.value))

    return parseInput({ document, options, schemas })
  },
})
