import { pickStrings } from '@internals/utils'
import { ast, defineExtension, Diagnostics } from '@kubb/kit'
import type { AdapterContext, AdapterFactory } from '@kubb/kit'
import { createRefs, createSchemaParser, DEFAULT_PARSER_OPTIONS, getExternalDocs, pickExtensions, type SchemaObject } from '@kubb/schema-json'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { SCHEMA_REF_PREFIX } from './schema/components.ts'
import { buildDiscriminatorChildMap, patchDiscriminatorNode } from './schema/discriminator.ts'
import type { DiscriminatorTarget } from './schema/discriminator.ts'
import { upgradeDocument } from './document/upgrade-document.ts'
import { validateDocument, validateDocumentInWorker } from './document/validate.ts'
import { macroCamelCasePathParams } from './macros/macro-camel-case-path-params.ts'
import { macroRootEnums } from './macros/macro-root-enums.ts'
import { getSchemas } from './schema/components.ts'
import { toAuthSchemes } from './operation/security.ts'
import { resolveBaseUrl, toInputServers } from './operation/server.ts'
import { toInputTags } from './operation/tag.ts'
import { isLegacyDocument } from './document/document-version.ts'
import { getOperations } from './operation/operations.ts'
import { parseOperation } from './operation/parse-operation.ts'
import { groupUnsupportedFormats, scanSchema } from './schema/schema-diagnostics.ts'
import type { AdapterOas } from './adapter-options.ts'
import type { Document } from './document/document.ts'

/**
 * The `name` of `@kubb/adapter-oas`, used to identify this adapter in a Kubb config.
 */
export const adapterOasName: AdapterOas['name'] = 'oas'

/**
 * Returns the named schemas. A document with only other components still declares its `$ref` targets, so it has an empty list.
 */
function getDefinitions({ components }: Document): Record<string, unknown> | undefined {
  return components && (components.schemas ?? {})
}

function parseInput({ document: { value: document }, options }: Pick<AdapterContext<AdapterOas>, 'document' | 'options'>): Partial<ast.InputNode> {
  const { contentType, server, discriminator } = options
  const refs = createRefs({ document, schemaPrefix: SCHEMA_REF_PREFIX })
  const { components, renames } = getSchemas(document, { contentType }, refs)
  const parseSchema = createSchemaParser({
    refs,
    definitions: getDefinitions(document),
    isLegacy: isLegacyDocument(document),
    renames,
    options,
    discriminatorMode: discriminator,
  }).parse

  const schemaNodes: Array<ast.SchemaNode> = []
  const discriminatorParents: Array<ast.SchemaNode> = []
  // A pure alias is named after its target, so read that before it gets its own name.
  const aliases = new Map<string, string>()
  for (const { name, schema, pointer } of components) {
    const parsed = parseSchema({ schema, name })
    const node = { ...parsed, name, pointer }
    schemaNodes.push(node)
    scanSchema(node)
    if (parsed.type === 'ref' && parsed.name && parsed.name !== name) aliases.set(name, parsed.name)
    if (discriminator === 'propagate' && isDiscriminatorParent(schema)) discriminatorParents.push(node)
  }
  const discriminatorChildMap = buildDiscriminatorChildMap(discriminatorParents)

  const input = ast.factory.createInput({
    operations: getOperations(document, refs).map((operation) => parseOperation({ operation, document, refs, contentType, options, parseSchema })),
    schemas: schemaNodes,
    meta: toInputMeta({ document, server, authSchemes: toAuthSchemes(document.components?.securitySchemes, refs) }),
  })
  const node = ast.macro.apply(input, getMacros(options))

  // The enums are out by now, so one that an alias copies or a discriminator replaces keeps its place in the output.
  return { ...node, schemas: resolveSchemaNodes({ schemas: node.schemas, aliases, discriminatorChildMap }) }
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
 * import { defineConfig } from 'kubb/config'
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
export const adapterOas: AdapterFactory<AdapterOas> = defineExtension<AdapterOas>({
  kind: 'adapter',
  meta: { name: adapterOasName, version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  setup({
    validate = false,
    contentType,
    server,
    discriminator = 'preserve',
    enums = 'inline',
    pathParamsCasing,
    dateType = DEFAULT_PARSER_OPTIONS.dateType,
    integerType = DEFAULT_PARSER_OPTIONS.integerType,
    unknownType = DEFAULT_PARSER_OPTIONS.unknownType,
    enumSuffix = DEFAULT_PARSER_OPTIONS.enumSuffix,
    emptySchemaType = unknownType || DEFAULT_PARSER_OPTIONS.emptySchemaType,
  }) {
    return {
      options: { validate, contentType, server, discriminator, enums, pathParamsCasing, dateType, integerType, unknownType, emptySchemaType, enumSuffix },
    }
  },
  match: (value) => 'openapi' in value || 'swagger' in value,
  upgrade: upgradeDocument,
  validate: ({ document, throwOnError }) => validateDocument(document.value, { throwOnError }),
  async parse({ document, options }) {
    const validation = options.validate ? validateDocumentInWorker(document.value) : undefined
    try {
      return groupUnsupportedFormats(() => parseInput({ document, options }))
    } finally {
      await validation
    }
  },
})
