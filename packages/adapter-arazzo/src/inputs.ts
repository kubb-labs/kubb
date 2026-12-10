import { escapePointerToken, pascalCase } from '@internals/utils'
import { adapterOas } from '@kubb/adapter-oas'
import { ast } from '@kubb/kit'
import type { AdapterArazzoResolvedOptions, ArazzoDocument } from './types.ts'

const COMPONENT_INPUT_REF = /^(?:#\/components\/inputs\/|\$components\.inputs\.)(.+)$/

function rewriteRefTarget(entry: string, selfSchemaName: string, componentNames: ReadonlyMap<string, string>): string {
  if (entry.startsWith('#/$defs/') || entry.startsWith('#/definitions/')) {
    return `#/components/schemas/${escapePointerToken(selfSchemaName)}${entry.slice(1)}`
  }
  const compMatch = COMPONENT_INPUT_REF.exec(entry)
  if (!compMatch?.[1]) return entry
  const [compName, ...rest] = compMatch[1].split('/')
  const mapped = compName ? (componentNames.get(compName) ?? compName) : ''
  return `#/components/schemas/${escapePointerToken(mapped)}${rest.length ? `/${rest.join('/')}` : ''}`
}

function rewriteInputRefs(value: unknown, selfSchemaName: string, componentNames: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => rewriteInputRefs(item, selfSchemaName, componentNames))
  }
  if (!value || typeof value !== 'object') {
    return value
  }

  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    out[key] =
      key === '$ref' && typeof entry === 'string'
        ? rewriteRefTarget(entry, selfSchemaName, componentNames)
        : rewriteInputRefs(entry, selfSchemaName, componentNames)
  }
  return out
}

function remapSchemaPointer(node: ast.SchemaNode, fromPrefix: string, toPrefix: string): ast.SchemaNode {
  return ast.node.transform(node, {
    schema(schemaNode) {
      if (!schemaNode.pointer?.startsWith(fromPrefix)) return undefined
      return { ...schemaNode, pointer: `${toPrefix}${schemaNode.pointer.slice(fromPrefix.length)}` }
    },
  }) as ast.SchemaNode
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

function buildSyntheticInputsDoc(
  doc: ArazzoDocument,
  workflowBaseNames: ReadonlyArray<string>,
  takenNames: Set<string>,
): {
  inputSchemaTargets: Map<number, string>
  componentNameMap: Map<string, string>
  syntheticDoc: Record<string, unknown> | null
} {
  const componentEntries = Object.entries(doc.components?.inputs ?? {})
  const workflowsWithInputs = doc.workflows.filter((wf) => wf.inputs !== undefined).length
  if (componentEntries.length === 0 && workflowsWithInputs === 0) {
    return { inputSchemaTargets: new Map(), componentNameMap: new Map(), syntheticDoc: null }
  }

  const componentReserve = new Set(takenNames)
  for (const base of workflowBaseNames) {
    componentReserve.add(pascalCase(`${base}Output`))
  }

  const inputSchemaTargets = new Map<number, string>()
  doc.workflows.forEach((wf, index) => {
    const inputName = `${workflowBaseNames[index]!}Input`
    takenNames.add(pascalCase(inputName))
    componentReserve.add(pascalCase(inputName))
    if (wf.inputs !== undefined) {
      inputSchemaTargets.set(index, inputName)
    }
  })

  const componentNameMap = new Map<string, string>()
  for (const [name] of componentEntries) {
    const mapped = claimUniqueName(name, componentReserve)
    componentNameMap.set(name, mapped)
    takenNames.add(pascalCase(mapped))
  }

  const syntheticSchemas: Record<string, unknown> = {}
  for (const [origName, rawSchema] of componentEntries) {
    const mappedName = componentNameMap.get(origName)!
    syntheticSchemas[mappedName] = rewriteInputRefs(rawSchema, mappedName, componentNameMap)
  }
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    syntheticSchemas[schemaName] = rewriteInputRefs(doc.workflows[index]!.inputs!, schemaName, componentNameMap)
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
  signal,
}: {
  doc: ArazzoDocument
  workflowBaseNames: ReadonlyArray<string>
  options: AdapterArazzoResolvedOptions
  signal?: AbortSignal
}): Promise<{
  inputSchemas: Map<number, ast.SchemaNode>
  extraSchemas: Array<ast.SchemaNode>
  takenNames: Set<string>
}> {
  const takenNames = new Set<string>(workflowBaseNames.map((base) => pascalCase(`${base}Input`)))
  const { inputSchemaTargets, componentNameMap, syntheticDoc } = buildSyntheticInputsDoc(doc, workflowBaseNames, takenNames)
  if (!syntheticDoc) {
    return { inputSchemas: new Map(), extraSchemas: [], takenNames }
  }

  const schemaAdapter = adapterOas({
    validate: false,
    discriminator: options.discriminator,
    enums: options.enums,
    enumSuffix: options.enumSuffix,
    dateType: options.dateType,
    integerType: options.integerType,
    unknownType: options.unknownType,
    emptySchemaType: options.emptySchemaType,
  })

  const { node: parsed } = await schemaAdapter.parse({ type: 'data', data: syntheticDoc }, { signal })
  const byName = new Map(parsed.schemas.filter((s): s is ast.SchemaNode & { name: string } => Boolean(s.name)).map((s) => [s.name, s]))

  const inputSchemas = new Map<number, ast.SchemaNode>()
  for (const [index, schemaName] of inputSchemaTargets.entries()) {
    const node = byName.get(schemaName)
    if (node) {
      inputSchemas.set(index, remapSchemaPointer(node, `#/components/schemas/${escapePointerToken(schemaName)}`, `#/workflows/${index}/inputs`))
    }
  }

  const componentOriginByMapped = new Map<string, string>([...componentNameMap.entries()].map(([orig, mapped]) => [mapped, orig]))
  const claimedInputNames = new Set(inputSchemaTargets.values())
  const extraSchemas = parsed.schemas
    .filter((schema) => !schema.name || !claimedInputNames.has(schema.name))
    .map((schema) => {
      if (schema.name) takenNames.add(pascalCase(schema.name))
      const origName = schema.name ? componentOriginByMapped.get(schema.name) : undefined
      return origName
        ? remapSchemaPointer(schema, `#/components/schemas/${escapePointerToken(schema.name!)}`, `#/components/inputs/${escapePointerToken(origName)}`)
        : schema
    })

  return { inputSchemas, extraSchemas, takenNames }
}
