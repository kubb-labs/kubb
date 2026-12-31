import { defined } from '@internals/utils'
import type { Expression, ObjectExpression } from '../../typescript/parser.ts'
import { nodeTypes } from './source-nodes.ts'
import { appendItem, printKey, printValue, type Quote, removeItem, replaceText, wrapPath } from './text.ts'
import type { OptionValue } from './config-edit.ts'
import type { EditResult } from './edit-result.ts'
import { findProperty, isOverridden, readLiteral } from './find.ts'

type FoundPath = { object: ObjectExpression; index: number; value: Expression } | { object: ObjectExpression; missing: number } | { reason: string }

/** Follows `path` to its literal, or to the first missing key. Refuses a value set in code. */
function findPath(options: ObjectExpression, path: Array<string>): FoundPath {
  let object = options

  for (const [depth, key] of path.entries()) {
    const found = findProperty(object, key)
    if (!found) return { object, missing: depth }
    if (isOverridden(object, found.index)) {
      return { reason: `${path.slice(0, depth + 1).join('.')} can be overridden by a spread after it, so it is customized in code` }
    }

    const { member, index } = found
    const isLast = depth === path.length - 1
    if (isLast) {
      return member.type === nodeTypes.property && readLiteral(member.value) !== undefined
        ? { object, index, value: member.value }
        : { reason: `${path.join('.')} is customized in code` }
    }
    if (member.type !== nodeTypes.property || member.value.type !== nodeTypes.objectExpression) {
      return { reason: `${key} is not an object, so ${path.join('.')} cannot be reached` }
    }
    object = member.value
  }
  return { reason: 'no option path given' }
}

export function setAtPath({
  source,
  options,
  path,
  value,
  quote,
}: {
  source: string
  options: ObjectExpression
  path: Array<string>
  value: OptionValue
  quote: Quote
}): EditResult {
  const target = findPath(options, path)
  if ('reason' in target) return target
  if ('missing' in target) {
    const [key, ...rest] = path.slice(target.missing)
    return { source: appendItem(source, target.object, `${printKey(defined(key), quote)}: ${printValue(wrapPath(rest, value), quote)}`) }
  }
  return { source: replaceText(source, target.value.start, target.value.end, printValue(value, quote)) }
}

export function removeAtPath({ source, options, path }: { source: string; options: ObjectExpression; path: Array<string> }): EditResult {
  const target = findPath(options, path)
  if ('reason' in target) return target
  if ('missing' in target) return { source }
  return { source: removeItem(source, target.object, target.index) }
}
