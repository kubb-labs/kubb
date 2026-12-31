import { getErrorMessage } from '@internals/utils'
import { type Comment, type Expression, type Program, parse } from 'yuku'

export type {
  ArrayExpression,
  AssignmentExpression,
  BindingProperty,
  CallExpression,
  Comment,
  Expression,
  ImportDeclaration,
  ObjectExpression,
  ObjectPropertyKind,
  Program,
  RestElement,
  SpreadElement,
  VariableDeclaration,
} from 'yuku'

/** Node types the config editor reads from the yuku AST. */
export const nodeTypes = {
  arrayExpression: 'ArrayExpression',
  arrayPattern: 'ArrayPattern',
  assignmentPattern: 'AssignmentPattern',
  arrowFunctionExpression: 'ArrowFunctionExpression',
  assignmentExpression: 'AssignmentExpression',
  blockStatement: 'BlockStatement',
  callExpression: 'CallExpression',
  classDeclaration: 'ClassDeclaration',
  exportDefaultDeclaration: 'ExportDefaultDeclaration',
  exportNamedDeclaration: 'ExportNamedDeclaration',
  expressionStatement: 'ExpressionStatement',
  functionDeclaration: 'FunctionDeclaration',
  functionExpression: 'FunctionExpression',
  identifier: 'Identifier',
  importDeclaration: 'ImportDeclaration',
  importSpecifier: 'ImportSpecifier',
  literal: 'Literal',
  memberExpression: 'MemberExpression',
  objectExpression: 'ObjectExpression',
  objectPattern: 'ObjectPattern',
  property: 'Property',
  restElement: 'RestElement',
  returnStatement: 'ReturnStatement',
  spreadElement: 'SpreadElement',
  tSAsExpression: 'TSAsExpression',
  tSEnumDeclaration: 'TSEnumDeclaration',
  tSImportEqualsDeclaration: 'TSImportEqualsDeclaration',
  tSModuleDeclaration: 'TSModuleDeclaration',
  tSSatisfiesExpression: 'TSSatisfiesExpression',
  templateLiteral: 'TemplateLiteral',
  unaryExpression: 'UnaryExpression',
  variableDeclaration: 'VariableDeclaration',
} as const

export const commentTypes = { line: 'Line' } as const
export const propertyKinds = { init: 'init' } as const
export const unaryOperators = { minus: '-', plus: '+' } as const
const diagnosticSeverities = { error: 'error' } as const

/** A parsed file: its statements and every comment in it, or why it could not be parsed. */
export type ParsedSource = { program: Program; comments: ReadonlyArray<Comment> } | { reason: string }

function isBindingLoadError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'ERR_DLOPEN_FAILED' || code === 'MODULE_NOT_FOUND' || /native binding/i.test(getErrorMessage(error))
}

/**
 * Parses `source` as a TypeScript module. Never throws: a syntax error, a native parser that
 * cannot load on this platform, or a parser crash on this file comes back as a `reason` that says which.
 */
export function parseSource(source: string): ParsedSource {
  try {
    // Parentheses are dropped, so `export default (defineConfig({}))` reads as the call itself.
    const { program, comments, diagnostics } = parse(source, { lang: 'ts', sourceType: 'module', preserveParens: false })
    if (diagnostics.some((diagnostic) => diagnostic.severity === diagnosticSeverities.error)) return { reason: 'the config file could not be parsed' }
    return { program, comments }
  } catch (error) {
    if (isBindingLoadError(error)) return { reason: `the config parser could not load on this platform: ${getErrorMessage(error)}` }
    return { reason: `the config parser failed on this file: ${getErrorMessage(error)}` }
  }
}

/** Parses `source` as one expression, such as a commented-out `pluginTs({ ... })` call. */
export function parseExpression(source: string): Expression | undefined {
  const parsed = parseSource(source)
  if ('reason' in parsed) return undefined
  const [statement] = parsed.program.body
  return parsed.program.body.length === 1 && statement?.type === nodeTypes.expressionStatement ? statement.expression : undefined
}
