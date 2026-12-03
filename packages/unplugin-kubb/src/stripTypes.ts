import {
  type AccessorProperty,
  type ClassDeclaration,
  type ClassExpression,
  type Expression,
  type FunctionParameter,
  type MethodDefinition,
  type Node,
  type ObjectProperty,
  type PropertyDefinition,
  parse,
  print,
  type TSEnumDeclaration,
  type VariableDeclaration,
  type Visitors,
  type WalkContext,
  walk,
} from 'yuku'

/**
 * Node types this module reads from the yuku AST.
 */
const nodeTypes = {
  literal: 'Literal',
  unaryExpression: 'UnaryExpression',
  identifier: 'Identifier',
  property: 'Property',
  variableDeclaration: 'VariableDeclaration',
  variableDeclarator: 'VariableDeclarator',
  objectExpression: 'ObjectExpression',
  classDeclaration: 'ClassDeclaration',
  importSpecifier: 'ImportSpecifier',
  tsEnumDeclaration: 'TSEnumDeclaration',
  tsTypeAliasDeclaration: 'TSTypeAliasDeclaration',
  tsInterfaceDeclaration: 'TSInterfaceDeclaration',
  tsDeclareFunction: 'TSDeclareFunction',
  tsModuleDeclaration: 'TSModuleDeclaration',
  tsImportEqualsDeclaration: 'TSImportEqualsDeclaration',
  tsEmptyBodyFunctionExpression: 'TSEmptyBodyFunctionExpression',
} as const

/**
 * Reads a member value written as a number or a negative number, the only values whose name TypeScript also maps back.
 */
function numberOf(value: Expression): number | undefined {
  if (value.type === nodeTypes.literal && typeof value.value === 'number') return value.value
  if (
    value.type === nodeTypes.unaryExpression &&
    value.operator === '-' &&
    value.argument.type === nodeTypes.literal &&
    typeof value.argument.value === 'number'
  ) {
    return -value.argument.value
  }
  return undefined
}

/**
 * Builds the object TypeScript emits for an enum: each member by name and, for a numeric member, its name by value.
 * The new nodes take the enum's span, as they replace it.
 */
function enumToObject(declaration: TSEnumDeclaration): VariableDeclaration {
  const span = { start: declaration.start, end: declaration.end }
  const property = (key: ObjectProperty['key'], value: Expression): ObjectProperty => ({
    ...span,
    type: nodeTypes.property,
    kind: 'init',
    key,
    value,
    computed: false,
    method: false,
    shorthand: false,
  })
  const properties: Array<ObjectProperty> = []
  let next = 0

  for (const member of declaration.body.members) {
    const value = member.initializer ?? { ...span, type: nodeTypes.literal, value: next, raw: String(next) }
    const number = numberOf(value)
    next = number === undefined ? Number.NaN : number + 1
    properties.push(property(member.id, value))
    if (number !== undefined) {
      const name = member.id.type === nodeTypes.identifier ? member.id.name : String(member.id.type === nodeTypes.literal ? member.id.value : '')
      properties.push(
        property(
          { ...span, type: nodeTypes.literal, value: String(number), raw: JSON.stringify(String(number)) },
          { ...span, type: nodeTypes.literal, value: name, raw: JSON.stringify(name) },
        ),
      )
    }
  }

  return {
    ...span,
    type: nodeTypes.variableDeclaration,
    kind: 'const',
    declare: false,
    declarations: [
      { ...span, type: nodeTypes.variableDeclarator, id: declaration.id, init: { ...span, type: nodeTypes.objectExpression, properties }, definite: false },
    ],
  }
}

/**
 * Removes a node that only exists for the type checker.
 */
function remove(_node: Node, ctx: WalkContext): void {
  ctx.remove()
}

/**
 * Replaces a type-only wrapper, such as `value as Type` or `value!`, with the expression inside it.
 */
function unwrap(node: { expression: Expression }, ctx: WalkContext): void {
  ctx.replace(node.expression)
}

/**
 * Whether a declaration leaves no JavaScript behind: a type, an overload signature, a namespace, an `import =`, or anything under `declare`.
 */
function isTypeOnly(declaration: Node): boolean {
  switch (declaration.type) {
    case nodeTypes.tsTypeAliasDeclaration:
    case nodeTypes.tsInterfaceDeclaration:
    case nodeTypes.tsDeclareFunction:
    case nodeTypes.tsModuleDeclaration:
    case nodeTypes.tsImportEqualsDeclaration:
      return true
    case nodeTypes.variableDeclaration:
    case nodeTypes.classDeclaration:
    case nodeTypes.tsEnumDeclaration:
      return declaration.declare === true
    default:
      return false
  }
}

/**
 * Whether an import or export lists names and every one is `type`. One with no names stays, as it runs the module.
 */
function everyTypeOnly(kinds: Array<string | undefined>): boolean {
  return kinds.length > 0 && kinds.every((kind) => kind === 'type')
}

/**
 * Removes the `this` parameter, and clears the `?` and the decorators of any other.
 */
function stripParameter(node: FunctionParameter, ctx: WalkContext): void {
  if (node.type === nodeTypes.identifier && node.name === 'this' && ctx.key === 'params') {
    ctx.remove()
    return
  }
  if ('optional' in node) node.optional = false
  if ('decorators' in node) node.decorators = []
}

/**
 * Removes a class under `declare` and clears `abstract` on any other.
 */
function stripClass(node: ClassDeclaration | ClassExpression, ctx: WalkContext): void {
  if (node.declare) {
    ctx.remove()
    return
  }
  node.abstract = false
}

/**
 * Removes a class member with no JavaScript output, a `declare` field or an overload signature, and clears the TypeScript modifiers of any other.
 */
function stripClassMember(node: PropertyDefinition | AccessorProperty | MethodDefinition, ctx: WalkContext): void {
  if (('declare' in node && node.declare) || node.value?.type === nodeTypes.tsEmptyBodyFunctionExpression) {
    ctx.remove()
    return
  }
  node.accessibility = null
  node.override = false
  node.optional = false
  if ('readonly' in node) node.readonly = false
  if ('definite' in node) node.definite = false
}

/**
 * What to do with each TypeScript-only node. Every other node is JavaScript already and stays as it is.
 */
const visitors: Visitors = {
  TSTypeAliasDeclaration: remove,
  TSInterfaceDeclaration: remove,
  TSDeclareFunction: remove,
  TSModuleDeclaration: remove,
  TSImportEqualsDeclaration: remove,
  TSExportAssignment: remove,
  TSNamespaceExportDeclaration: remove,
  TSIndexSignature: remove,
  TSAbstractMethodDefinition: remove,
  TSAbstractPropertyDefinition: remove,
  TSAbstractAccessorProperty: remove,
  TSTypeAnnotation: remove,
  TSTypeParameterDeclaration: remove,
  TSTypeParameterInstantiation: remove,
  TSClassImplements: remove,
  TSAsExpression: unwrap,
  TSSatisfiesExpression: unwrap,
  TSNonNullExpression: unwrap,
  TSTypeAssertion: unwrap,
  TSInstantiationExpression: unwrap,
  TSEnumDeclaration(node, ctx) {
    if (node.declare) ctx.remove()
    else ctx.replace(enumToObject(node))
  },
  TSParameterProperty(node, ctx) {
    ctx.replace(node.parameter)
  },
  ImportDeclaration(node, ctx) {
    const kinds = node.specifiers.map((specifier) => (specifier.type === nodeTypes.importSpecifier ? specifier.importKind : undefined))
    if (node.importKind === 'type' || everyTypeOnly(kinds)) ctx.remove()
  },
  ImportSpecifier(node, ctx) {
    if (node.importKind === 'type') ctx.remove()
  },
  ExportNamedDeclaration(node, ctx) {
    const typeOnly = node.declaration ? isTypeOnly(node.declaration) : everyTypeOnly(node.specifiers.map((specifier) => specifier.exportKind))
    if (node.exportKind === 'type' || typeOnly) ctx.remove()
  },
  ExportSpecifier(node, ctx) {
    if (node.exportKind === 'type') ctx.remove()
  },
  ExportAllDeclaration(node, ctx) {
    if (node.exportKind === 'type') ctx.remove()
  },
  ExportDefaultDeclaration(node, ctx) {
    if (isTypeOnly(node.declaration)) ctx.remove()
  },
  VariableDeclaration(node, ctx) {
    if (node.declare) ctx.remove()
  },
  VariableDeclarator(node) {
    node.definite = false
  },
  ClassDeclaration: stripClass,
  ClassExpression: stripClass,
  PropertyDefinition: stripClassMember,
  AccessorProperty: stripClassMember,
  MethodDefinition: stripClassMember,
  Identifier: stripParameter,
  ObjectPattern: stripParameter,
  ArrayPattern: stripParameter,
  AssignmentPattern: stripParameter,
  RestElement: stripParameter,
}

/**
 * Turns generated TypeScript into JavaScript: types are stripped and enums become plain objects, as `tsc` emits them.
 * Syntax with no JavaScript form, such as a namespace or a constructor parameter property, is dropped.
 */
export function stripTypes(source: string, fileName: string): string {
  const { program, diagnostics } = parse(source, { lang: 'ts', sourceType: 'module' })
  const error = diagnostics.find((diagnostic) => diagnostic.severity === 'error')
  if (error) throw new SyntaxError(`${fileName}: ${error.message}`)

  walk(program, visitors)

  return print(program).code
}
