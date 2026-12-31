import type { Program, RestElement, VariableDeclaration } from '../../typescript/parser.ts'
import { nodeTypes } from './source-nodes.ts'

/** The names the file declares at its top level, exported or not: variables, functions, classes, enums, namespaces. */
export function declaredNames(program: Program): Set<string> {
  return new Set(
    program.body.flatMap((statement) => [
      ...namesOf(statement.type === nodeTypes.exportNamedDeclaration ? statement.declaration : statement),
      ...nestedVarNames(statement),
    ]),
  )
}

type Statement = Program['body'][number]

/**
 * The names a `var` declares inside a block, branch or loop of a top-level statement. `var` binds them for the whole
 * module, unlike `let` and `const`. A function body has its own scope, so it is not entered.
 */
function nestedVarNames(statement: Statement): Array<string> {
  return childStatements(statement).flatMap((child) => [
    ...(child.type === nodeTypes.variableDeclaration && child.kind === 'var' ? child.declarations.flatMap((declarator) => patternNames(declarator.id)) : []),
    ...nestedVarNames(child),
  ])
}

// The statements directly inside a block, branch, loop, `try`, `switch` or label, including a loop's `var` head.
function childStatements(statement: Statement): Array<Statement> {
  if (statement.type === nodeTypes.functionDeclaration) return []
  const node = statement as Statement & Partial<Record<'body' | 'consequent' | 'alternate' | 'block' | 'finalizer' | 'init' | 'left', unknown>>
  const children = [node.body, node.consequent, node.alternate, node.block, node.finalizer, node.init, node.left]
  if (statement.type === 'TryStatement') children.push(statement.handler?.body)
  if (statement.type === 'SwitchStatement') children.push(...statement.cases.flatMap((entry) => entry.consequent))

  return children.flatMap((child) => (Array.isArray(child) ? child : [child])).filter(isNestedStatement)
}

// Statements and blocks to look through, leaving out functions and classes, which scope their own `var`.
function isNestedStatement(node: unknown): node is Statement {
  if (!node || typeof node !== 'object' || !('type' in node) || typeof node.type !== 'string') return false

  return node.type.endsWith('Statement') || node.type === nodeTypes.variableDeclaration
}

// Declarations that bind the one name in their `id`.
const NAMED_DECLARATIONS = new Set<string>([
  nodeTypes.functionDeclaration,
  nodeTypes.classDeclaration,
  nodeTypes.tSEnumDeclaration,
  nodeTypes.tSModuleDeclaration,
  nodeTypes.tSImportEqualsDeclaration,
])

// An `export` without a declaration, such as `export { a }`, has `null` here.
function namesOf(declaration: Statement | null): Array<string> {
  if (declaration?.type === nodeTypes.variableDeclaration) return declaration.declarations.flatMap((declarator) => patternNames(declarator.id))
  if (!declaration || !NAMED_DECLARATIONS.has(declaration.type) || !('id' in declaration)) return []
  const { id } = declaration

  return id?.type === nodeTypes.identifier ? [id.name] : []
}

type BindingPattern = VariableDeclaration['declarations'][number]['id']
// An array or rest pattern can also assign to a member expression, such as `[a.b] = list`, which declares no name.
type PatternNode = BindingPattern | RestElement | Extract<BindingPattern, { type: typeof nodeTypes.arrayPattern }>['elements'][number]

/** The names a binding pattern declares: `a`, or each name in `{ a, b: c }`, `[d, ...e]` and `f = 1`. */
function patternNames(pattern: PatternNode): Array<string> {
  if (!pattern) return []
  if (pattern.type === nodeTypes.identifier) return [pattern.name]
  if (pattern.type === nodeTypes.objectPattern) {
    return pattern.properties.flatMap((entry) => patternNames(entry.type === nodeTypes.restElement ? entry : entry.value))
  }
  if (pattern.type === nodeTypes.arrayPattern) return pattern.elements.flatMap((element) => patternNames(element))
  if (pattern.type === nodeTypes.assignmentPattern) return patternNames(pattern.left)

  return pattern.type === nodeTypes.restElement ? patternNames(pattern.argument) : []
}
