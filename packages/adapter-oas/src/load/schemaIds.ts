import { escapePointerToken, memo } from '@internals/utils'
import { namedEntryKeys } from '../constants.ts'

const DATA_KEYS = new Set(['example', 'examples', 'const', 'enum', 'default'])
const TARGET_KEYS = ['$id', '$anchor', '$dynamicAnchor'] as const

// A named map's keys are entry names, so an `x-` or `default` key there is a real entry.
function isNamedMap({ node, keyword }: { node: object; keyword: string | undefined }): boolean {
  return keyword !== undefined && !Array.isArray(node) && namedEntryKeys.has(keyword)
}

function childKeyword({ node, key, named }: { node: object; key: string; named: boolean }): string | undefined {
  return named || Array.isArray(node) ? undefined : key
}

function walk(node: unknown, pointer: string, visit: (node: Record<string, unknown>, pointer: string) => void, keyword?: string): void {
  if (!node || typeof node !== 'object') return
  if (!Array.isArray(node)) visit(node as Record<string, unknown>, pointer)
  const named = isNamedMap({ node, keyword })
  for (const [key, value] of Object.entries(node)) {
    if (!named && isDataOrExtension(key)) continue
    walk(value, `${pointer}/${escapePointerToken(key)}`, visit, childKeyword({ node, key, named }))
  }
}

export type DocumentScan = {
  /** A `$ref` points outside the document. */
  externalRef: boolean
  /** An `$id`, `$anchor` or `$dynamicAnchor` sits where {@link resolveSchemaIds} reads it. */
  schemaIds: boolean
  /** A `$ref` points into `#/paths/`. */
  pathRefs: boolean
}

function isDataOrExtension(key: string): boolean {
  return DATA_KEYS.has(key) || key.startsWith('x-')
}

function scanNode({ scan, node, readsIds }: { scan: DocumentScan; node: object; readsIds: boolean }): void {
  const record = node as Record<string, unknown>
  const ref = record['$ref']
  if (typeof ref === 'string' && !ref.startsWith('#')) scan.externalRef = true
  if (typeof ref === 'string' && ref.startsWith('#/paths/')) scan.pathRefs = true
  if (readsIds && !Array.isArray(node) && TARGET_KEYS.some((key) => typeof record[key] === 'string')) scan.schemaIds = true
}

/** Answers, in one walk and without building JSON pointers, what the loading steps after it need to know. */
export function scanDocument(document: unknown): DocumentScan {
  const scan: DocumentScan = { externalRef: false, schemaIds: false, pathRefs: false }
  const visit = ({ node, readsIds, keyword }: { node: unknown; readsIds: boolean; keyword?: string }): void => {
    if (!node || typeof node !== 'object') return
    scanNode({ scan, node, readsIds })
    const named = isNamedMap({ node, keyword })
    const record = node as Record<string, unknown>
    for (const key in record) {
      visit({ node: record[key], readsIds: readsIds && (named || !isDataOrExtension(key)), keyword: childKeyword({ node, key, named }) })
    }
  }
  visit({ node: document, readsIds: true })
  return scan
}

/**
 * The declaration in the nearest enclosing schema, else the only one, else `undefined`.
 */
function pick(declarations: Array<string> | undefined, pointer: string): string | undefined {
  if (!declarations) return undefined
  const enclosing = declarations.filter((target) => pointer === target || pointer.startsWith(`${target}/`))
  if (enclosing.length) return enclosing.reduce((a, b) => (b.length > a.length ? b : a))
  return declarations.length === 1 ? declarations[0] : undefined
}

/**
 * Rewrites, in place, each `$ref` to an `$id`, `$anchor` or `$dynamicAnchor`, and each `$dynamicRef`, into a
 * `#/...` pointer, so it is not fetched. Instance data and `x-` extensions are left as written.
 *
 * shortcut: `$id` matches the `$ref` string exactly and `$dynamicRef` resolves statically to the nearest
 * enclosing anchor, so a relative `$id` base or a recursively extended schema is not followed, upgrade when a spec needs that.
 */
export function resolveSchemaIds(document: unknown): void {
  const targets = memo.create<string, Array<string>>()
  const declare = (key: string, pointer: string) => memo(targets, key, () => []).push(pointer)
  walk(document, '#', (node, pointer) => {
    if (typeof node['$id'] === 'string') declare(node['$id'], pointer)
    for (const key of ['$anchor', '$dynamicAnchor']) {
      if (typeof node[key] === 'string') declare(`#${node[key]}`, pointer)
    }
  })
  if (!targets.size) return

  walk(document, '#', (node, pointer) => {
    const ref = typeof node['$ref'] === 'string' ? pick(targets.get(node['$ref']), pointer) : undefined
    if (ref) node['$ref'] = ref
    const dynamicRef = typeof node['$dynamicRef'] === 'string' ? pick(targets.get(node['$dynamicRef']), pointer) : undefined
    if (dynamicRef && node['$ref'] === undefined) {
      node['$ref'] = dynamicRef
      delete node['$dynamicRef']
    }
  })
}
