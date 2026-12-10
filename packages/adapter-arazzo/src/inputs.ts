import { escapePointerToken, pascalCase } from '@internals/utils'
import { adapterOas } from '@kubb/adapter-oas'
import { ast } from '@kubb/kit'
import type { AdapterArazzoResolvedOptions, ArazzoDocument } from './types.ts'

const COMPONENT_INPUT_REF = /^(?:#\/components\/inputs\/|\$components\.inputs\.)(.+)$/

function rewriteRefTarget({
  entry,
  selfSchemaName,
  componentNames,
}: {
  entry: string
  selfSchemaName: string
  componentNames: ReadonlyMap<string, string>
}): string {
  if (entry.startsWith('#/$defs/') || entry.startsWith('#/definitions/')) {
    return `#/components/schemas/${escapePointerToken(selfSchemaName)}${entry.slice(1)}`
  }
  const compMatch = COMPONENT_INPUT_REF.exec(entry)
  if (!compMatch?.[1]) return entry
  const [compName, ...rest] = compMatch[1].split('/')
  const mapped = compName ? (componentNames.get(compName) ?? compName) : ''
  return `#/components/schemas/${escapePointerToken(mapped)}${rest.length ? `/${rest.join('/')}` : ''}`
}

function rewriteInputRefs({
  value,
  selfSchemaName,
  componentNames,
}: {
  value: unknown
  selfSchemaName: string
  componentNames: ReadonlyMap<string, string>
}): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteInputRefs({ value: item, selfSchemaName, componentNames }))
  }
  if (!value || typeof value !== 'object') {
    return value
  }

  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    out[key] =
      key === '$ref' && typeof entry === 'string'
        ? rewriteRefTarget({ entry, selfSchemaName, componentNames })
        : rewriteInputRefs({ value: entry, selfSchemaName, componentNames })
  }
  return out
}

function remapSchemaPrefixes({ node, remaps }: { node: ast.SchemaNode; remaps: ReadonlyArray<[string, string]> }): ast.SchemaNode {
  return ast.node.transform(node, {
    schema(schemaNode) {
      if (!schemaNode.pointer) return undefined
      for (const [fromPrefix, toPrefix] of remaps) {
        if (schemaNode.pointer === fromPrefix || schemaNode.pointer.startsWith(`${fromPrefix}/`)) {
          return { ...schemaNode, pointer: `${toPrefix}${schemaNode.pointer.slice(fromPrefix.length)}` }
        }
      }
      return undefined
    },
  }) as ast.SchemaNode
}

export function createOasSubAdapter({ options, validate }: { options: AdapterArazzoResolvedOptions; validate: boolean }): ReturnType<typeof adapterOas> {
  return adapterOas({
    validate,
    discriminator: options.discriminator,
    enums: options.enums,
    enumSuffix: options.enumSuffix,
    dateType: options.dateType,
    integerType: options.integerType,
    unknownType: options.unknownType,
    emptySchemaType: options.emptySchemaType,
  })
}

/**
 * Reserves a unique schema name (case-insensitively via `pascalCase`) inside `taken`.
 */
export function claimUniqueName(base: string, taken: Set<string>): string {
  const baseKey = pascalCase(base)
  if (!taken.has(baseKey)) {
    taken.add(baseKey)
    return base
  }
  let count = 2
  while (taken.has(pascalCase(`${base}_${count}`))) {
    count += 1
  }
  const unique = `${base}_${count}`
  taken.add(pascalCase(unique))
  return unique
}

function reserveComponentNames({
  componentNames,
  workflowBaseNames,
  takenNames,
}: {
  componentNames: ReadonlyArray<string>
  workflowBaseNames: ReadonlyArray<string>
  takenNames: Set<string>
}): Map<string, string> {
  const reserved = new Set(takenNames)
  for (const base of workflowBaseNames) {
    reserved.add(pascalCase(`${base}Input`))
    reserved.add(pascalCase(`${base}Output`))
  }
  const componentNameMap = new Map<string, string>()
  for (const name of componentNames) {
    const mapped = claimUniqueName(name, reserved)
    componentNameMap.set(name, mapped)
    takenNames.add(pascalCase(mapped))
  }
  return componentNameMap
}

function buildSyntheticInputsDoc({
  doc,
  workflowBaseNames,
  takenNames,
}: {
  doc: ArazzoDocument
  workflowBaseNames: ReadonlyArray<string>
  takenNames: Set<string>
}): {
  inputSchemaTargets: Map<number, string>
  componentNameMap: Map<string, string>
  syntheticDoc: Record<string, unknown> | null
} {
  const componentEntries = Object.entries(doc.components?.inputs ?? {})
  const inputSchemaTargets = new Map<number, string>()
  doc.workflows.forEach((wf, index) => {
    const inputName = `${workflowBaseNames[index]!}Input`
    takenNames.add(pascalCase(inputName))
    if (wf.inputs !== undefined) {
      inputSchemaTargets.set(index, inputName)
    }
  })

  if (componentEntries.length === 0 && inputSchemaTargets.size === 0) {
    return { inputSchemaTargets, componentNameMap: new Map(), syntheticDoc: null }
  }

  const componentNameMap = reserveComponentNames({
    componentNames: componentEntries.map(([name]) => name),
    workflowBaseNames,
    takenNames,
  })

  const syntheticSchemas: Record<string, unknown> = {}
  for (const [origName, rawSchema] of componentEntries) {
    const mappedName = componentNameMap.get(origName)!
    syntheticSchemas[mappedName] = rewriteInputRefs({ value: rawSchema, selfSchemaName: mappedName, componentNames: componentNameMap })
  }
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    syntheticSchemas[schemaName] = rewriteInputRefs({ value: doc.workflows[index]!.inputs!, selfSchemaName: schemaName, componentNames: componentNameMap })
  }

  return {
    inputSchemaTargets,
    componentNameMap,
    syntheticDoc: {
      openapi: '3.1.0',
      info: { title: doc.info.title || 'Arazzo', version: doc.info.version || '1.0.0' },
      paths: {},
      components: { schemas: syntheticSchemas },
    },
  }
}

/**
 * Converts `components.inputs` and declared workflow `inputs` via `@kubb/adapter-oas` into AST nodes.
 * Returns any claimed top-level schema names in `takenNames` so downstream outputs avoid collisions.
 */
export async function parseWorkflowInputs({
  doc,
  workflowBaseNames,
  options,
  schemaAdapter,
  signal,
}: {
  doc: ArazzoDocument
  workflowBaseNames: ReadonlyArray<string>
  options: AdapterArazzoResolvedOptions
  schemaAdapter?: ReturnType<typeof adapterOas>
  signal?: AbortSignal
}): Promise<{
  inputSchemas: Map<number, ast.SchemaNode>
  extraSchemas: Array<ast.SchemaNode>
  takenNames: Set<string>
}> {
  const takenNames = new Set<string>(workflowBaseNames.map((base) => pascalCase(`${base}Input`)))
  const { inputSchemaTargets, componentNameMap, syntheticDoc } = buildSyntheticInputsDoc({ doc, workflowBaseNames, takenNames })
  if (!syntheticDoc) {
    return { inputSchemas: new Map(), extraSchemas: [], takenNames }
  }

  const oasAdapter = schemaAdapter ?? createOasSubAdapter({ options, validate: false })
  const { node: parsed } = await oasAdapter.parse({ type: 'data', data: syntheticDoc }, { signal })
  const byName = new Map(parsed.schemas.filter((s): s is ast.SchemaNode & { name: string } => Boolean(s.name)).map((s) => [s.name, s]))

  const pointerRemaps: Array<[string, string]> = [
    ...[...inputSchemaTargets.entries()].map(([index, schemaName]): [string, string] => [
      `#/components/schemas/${escapePointerToken(schemaName)}`,
      `#/workflows/${index}/inputs`,
    ]),
    ...[...componentNameMap.entries()].map(([origName, mappedName]): [string, string] => [
      `#/components/schemas/${escapePointerToken(mappedName)}`,
      `#/components/inputs/${escapePointerToken(origName)}`,
    ]),
  ]

  const inputSchemas = new Map<number, ast.SchemaNode>()
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    const node = byName.get(schemaName)
    if (node) {
      inputSchemas.set(index, remapSchemaPrefixes({ node, remaps: pointerRemaps }))
    }
  }

  const claimedInputNames = new Set(inputSchemaTargets.values())
  const extraSchemas = parsed.schemas
    .filter((schema) => !schema.name || !claimedInputNames.has(schema.name))
    .map((schema) => {
      if (schema.name) takenNames.add(pascalCase(schema.name))
      return remapSchemaPrefixes({ node: schema, remaps: pointerRemaps })
    })

  return { inputSchemas, extraSchemas, takenNames }
}
