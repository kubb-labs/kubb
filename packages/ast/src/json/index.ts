import { nodeKinds, schemaTypes } from '../constants.ts'
import type { InputNode } from '../nodes/input.ts'
import { isRecord } from '../utils/isRecord.ts'

const version = 1

function isInputNode(value: unknown): value is InputNode {
  return isRecord(value) && value.kind === nodeKinds.input && Array.isArray(value.schemas) && Array.isArray(value.operations)
}

function isRef(value: unknown): value is { schema: unknown } {
  const node = value as { kind?: unknown; type?: unknown } | null
  return node?.kind === nodeKinds.schema && node.type === schemaTypes.ref
}

/**
 * Turns an `InputNode` into JSON text that `parse` reads back. Every schema a ref points at is written once,
 * where a plain `JSON.stringify(input)` writes it again at every ref.
 *
 * @example
 * ```ts
 * await writeFile('input.json', ast.json.stringify(input))
 * ```
 */
export function stringify(input: InputNode): string {
  const ids = new Map<unknown, number>()
  const targets: Array<unknown> = []

  function replacer(this: unknown, key: string, value: unknown): unknown {
    if (key !== 'schema' || !isRef(this)) return value
    // Spec data such as a `default` can look like a ref node. Its number is wrapped, so `parse` does not read it as a target.
    if (typeof value === 'number') return [value]
    if (typeof value !== 'object' || value === null) return value
    if (!ids.has(value)) {
      ids.set(value, targets.length)
      targets.push(value)
    }
    return ids.get(value)
  }

  const root = JSON.stringify(input, replacer)
  const encoded: Array<string> = []
  // A target can hold refs to targets not seen yet, so the list grows while this loop reads it.
  for (const target of targets) encoded.push(JSON.stringify(target, replacer))

  return `{"version":${version},"input":${root},"targets":[${encoded.join(',')}]}`
}

function readDocument(parsed: unknown): { input: InputNode; targets: Array<unknown> } {
  const document = isRecord(parsed) ? parsed : {}
  if (document.version !== version) {
    throw new Error(`Cannot read this AST JSON: expected format version ${version}, got ${JSON.stringify(document.version)}.`)
  }
  const { input, targets } = document
  if (!input || !Array.isArray(targets)) {
    throw new Error('Cannot read this AST JSON: `input` or `targets` is missing.')
  }
  if (!isInputNode(input)) {
    throw new Error('Cannot read this AST JSON: `input` is not an Input node with `schemas` and `operations` arrays.')
  }
  // A target is usually a Schema node, but spec data shaped like a ref, such as an example, writes a plain object.
  const badTarget = targets.findIndex((target) => typeof target !== 'object' || target === null)
  if (badTarget !== -1) {
    throw new Error(`Cannot read this AST JSON: target ${badTarget} is not an object.`)
  }
  return { input, targets }
}

// A wrapped value is spec data that only looks like a ref. A bare number is an index into `targets`.
function refSchema({ stored, targets }: { stored: Array<unknown> | number; targets: Array<unknown> }): unknown {
  if (Array.isArray(stored)) return stored[0]
  const target = targets[stored]
  if (!target) throw new Error(`Cannot read this AST JSON: a ref points at target ${stored}, which is missing.`)
  return target
}

/**
 * Reads the text `stringify` wrote back into an `InputNode`. Refs to one schema share one object again.
 * Throws on another format version, a malformed `input` or `targets`, or a ref whose target is missing.
 */
export function parse(text: string): InputNode {
  // Plain `JSON.parse` and one loop over the tree: a reviver made this about 5 times slower on a large spec.
  const { input, targets } = readDocument(JSON.parse(text))

  const stack: Array<unknown> = [input, ...targets]
  while (stack.length) {
    const value = stack.pop() as Record<string, unknown>
    const ref = isRef(value)
    for (const key in value) {
      const child = value[key]
      if (ref && key === 'schema' && (Array.isArray(child) || typeof child === 'number')) {
        value.schema = refSchema({ stored: child, targets })
        continue
      }
      if (typeof child === 'object' && child !== null) stack.push(child)
    }
  }

  return input
}
