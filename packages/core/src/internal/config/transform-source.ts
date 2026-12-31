import {
  b,
  type Expression,
  type JSXElement,
  type JSXFragment,
  type ObjectExpression,
  type ObjectProperty,
  parse,
  print,
  type SpreadElement,
  type Visitors,
  walk,
} from '../../typescript/parser.ts'
import { enumToObject } from '../typescript/enum-to-object.ts'

/**
 * The module the compiled JSX imports its factory functions from.
 */
const JSX_RUNTIME = '@kubb/renderer-jsx/jsx-runtime'

const JSX_IMPORT = `import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from ${JSON.stringify(JSX_RUNTIME)};\n`

const JSX_EXTENSION = /\.[jt]sx$/
const TYPESCRIPT_EXTENSION = /\.[cm]?tsx?$/
const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u

type JSXName = JSXElement['openingElement']['name']
type JSXAttributes = JSXElement['openingElement']['attributes']
type JSXChildren = JSXElement['children']

/**
 * A `key: value` entry of the props object. A name that is not an identifier, such as `data-id`, is quoted.
 */
function property(name: string, value: Expression): ObjectProperty {
  const key = IDENTIFIER.test(name) ? b.Identifier({ name }) : b.Literal({ value: name, raw: JSON.stringify(name) })

  return { type: 'Property', start: 0, end: 0, kind: 'init', key, value, computed: false, method: false, shorthand: false }
}

function text(value: string): Expression {
  return b.Literal({ value, raw: JSON.stringify(value) })
}

/**
 * Collapses the text between tags the way JSX does: a line break and the indent around it go,
 * and the lines that still hold text are joined by one space.
 */
function cleanText(value: string): string {
  const lines = value.split(/\r\n|\n|\r/)
  const kept: Array<string> = []

  lines.forEach((line, index) => {
    let trimmed = line.replaceAll('\t', ' ')
    if (index > 0) trimmed = trimmed.replace(/^ +/, '')
    if (index < lines.length - 1) trimmed = trimmed.replace(/ +$/, '')
    if (trimmed) kept.push(trimmed)
  })

  return kept.join(' ')
}

/**
 * The first argument of the call: a string for a host tag such as `<div>` or `<svg:path>`, and a reference for a component.
 */
function tagOf(name: JSXName): Expression {
  if (name.type === 'JSXNamespacedName') return text(`${name.namespace.name}:${name.name.name}`)
  if (name.type === 'JSXMemberExpression') {
    return b.MemberExpression({ object: tagOf(name.object), property: b.Identifier({ name: name.property.name }), computed: false })
  }
  if (/^[a-z]/.test(name.name) || name.name.includes('-')) return text(name.name)

  return b.Identifier({ name: name.name })
}

function childrenOf(children: JSXChildren): Array<Expression | SpreadElement> {
  const result: Array<Expression | SpreadElement> = []

  for (const child of children) {
    if (child.type === 'JSXText') {
      const value = cleanText(child.value)
      if (value) result.push(text(value))
    } else if (child.type === 'JSXExpressionContainer') {
      if (child.expression.type !== 'JSXEmptyExpression') result.push(child.expression)
    } else if (child.type === 'JSXSpreadChild') {
      result.push(b.SpreadElement({ argument: child.expression }))
    } else {
      result.push(child)
    }
  }

  return result
}

type JSXAttribute = Exclude<JSXAttributes[number], { type: 'JSXSpreadAttribute' }>

/**
 * The value of one attribute: `true` for a bare name, the string of a quoted value, or the expression in braces.
 * `undefined` for `a={}`, a syntax error the parser already reports.
 */
function valueOf(attribute: JSXAttribute): Expression | undefined {
  const { value } = attribute
  if (value === null) return b.Literal({ value: true, raw: 'true' })
  if (value.type === 'Literal') return text(value.value)
  if (value.type !== 'JSXExpressionContainer') return value

  return value.expression.type === 'JSXEmptyExpression' ? undefined : value.expression
}

/**
 * Splits the attributes into the props object and the `key`, which the runtime takes as its own argument.
 */
function propsOf(attributes: JSXAttributes): { properties: ObjectExpression['properties']; key: Expression | undefined } {
  const properties: ObjectExpression['properties'] = []
  let key: Expression | undefined

  for (const attribute of attributes) {
    if (attribute.type === 'JSXSpreadAttribute') {
      properties.push(b.SpreadElement({ argument: attribute.argument }))
      continue
    }

    const name = attribute.name.type === 'JSXNamespacedName' ? `${attribute.name.namespace.name}:${attribute.name.name.name}` : attribute.name.name
    const value = valueOf(attribute)
    if (name === 'key') key = value
    else if (value) properties.push(property(name, value))
  }

  return { properties, key }
}

/**
 * Builds the `_jsx(type, props, key)` call of the automatic JSX runtime. Nested elements stay as they are:
 * the walk visits the call next and compiles them in turn.
 */
function toCall(type: Expression, attributes: JSXAttributes, children: JSXChildren): Expression {
  const { properties, key } = propsOf(attributes)
  const items = childrenOf(children)
  const [first] = items
  // One child goes in as it is. Several, or a spread, go in as a list, which `_jsxs` takes.
  const single = items.length === 1 && first?.type !== 'SpreadElement' ? first : undefined
  if (items.length > 0) {
    properties.push(property('children', single ?? b.ArrayExpression({ elements: items })))
  }

  return b.CallExpression({
    callee: b.Identifier({ name: single || items.length === 0 ? '_jsx' : '_jsxs' }),
    arguments: [type, b.ObjectExpression({ properties }), ...(key ? [key] : [])],
  })
}

/**
 * Whether {@link transformSource} has work to do on this file. A TypeScript file without an enum
 * goes to Node as it is, so its line numbers stay those of the file on disk.
 */
export function needsTransform(filePath: string, source: string): boolean {
  return JSX_EXTENSION.test(filePath) || (TYPESCRIPT_EXTENSION.test(filePath) && /\benum\s/.test(source))
}

/**
 * Compiles what Node cannot run in a config module or a file it imports: JSX becomes calls into
 * the `@kubb/renderer-jsx` runtime, and an enum becomes the object `tsc` emits for it. Types stay
 * in place, since Node strips them itself.
 *
 * @example
 * ```ts
 * transformSource('export const file = <File name="pet.ts" />', '/abs/generator.tsx')
 * // import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "@kubb/renderer-jsx/jsx-runtime";
 * // export const file = _jsx(File, { name: "pet.ts" });
 * ```
 *
 * @throws {SyntaxError} When the file does not parse.
 */
export function transformSource(source: string, filePath: string): string {
  const isJsx = JSX_EXTENSION.test(filePath)
  const isTypeScript = TYPESCRIPT_EXTENSION.test(filePath)
  const { program, diagnostics } = parse(source, { lang: isJsx ? (isTypeScript ? 'tsx' : 'jsx') : 'ts', sourceType: 'module' })
  const error = diagnostics.find((diagnostic) => diagnostic.severity === 'error')
  if (error) throw new SyntaxError(`${filePath}: ${error.message}`)

  let hasJsx = false
  const visitors: Visitors = {
    JSXElement(node, ctx) {
      hasJsx = true
      ctx.replace(toCall(tagOf(node.openingElement.name), node.openingElement.attributes, node.children))
    },
    JSXFragment(node: JSXFragment, ctx) {
      hasJsx = true
      ctx.replace(toCall(b.Identifier({ name: '_Fragment' }), [], node.children))
    },
    TSEnumDeclaration(node, ctx) {
      if (!node.declare) ctx.replace(enumToObject(node))
    },
  }
  walk(program, visitors)

  const { code } = print(program)

  return hasJsx ? `${JSX_IMPORT}${code}` : code
}
