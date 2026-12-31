import type { Expression, ObjectProperty, TSEnumDeclaration, VariableDeclaration } from '../../typescript/parser.ts'

/**
 * Reads a member value written as a number or a negative number, the only values whose name TypeScript also maps back.
 */
function numberOf(value: Expression): number | undefined {
  if (value.type === 'Literal' && typeof value.value === 'number') return value.value
  if (value.type === 'UnaryExpression' && value.operator === '-' && value.argument.type === 'Literal' && typeof value.argument.value === 'number') {
    return -value.argument.value
  }
  return undefined
}

/**
 * Builds the object TypeScript emits for an enum: each member by name and, for a numeric member, its name by value.
 * The new nodes take the enum's span, as they replace it.
 */
export function enumToObject(declaration: TSEnumDeclaration): VariableDeclaration {
  const span = { start: declaration.start, end: declaration.end }
  const property = (key: ObjectProperty['key'], value: Expression): ObjectProperty => ({
    ...span,
    type: 'Property',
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
    const value = member.initializer ?? { ...span, type: 'Literal', value: next, raw: String(next) }
    const number = numberOf(value)
    next = number === undefined ? Number.NaN : number + 1
    properties.push(property(member.id, value))
    if (number !== undefined) {
      // A literal can be a number at runtime, whatever its type says.
      const literal: unknown = member.id.type === 'Literal' ? member.id.value : ''
      const name = member.id.type === 'Identifier' ? member.id.name : String(literal)
      properties.push(
        property(
          { ...span, type: 'Literal', value: String(number), raw: JSON.stringify(String(number)) },
          { ...span, type: 'Literal', value: name, raw: JSON.stringify(name) },
        ),
      )
    }
  }

  return {
    ...span,
    type: 'VariableDeclaration',
    kind: 'const',
    declare: false,
    declarations: [{ ...span, type: 'VariableDeclarator', id: declaration.id, init: { ...span, type: 'ObjectExpression', properties }, definite: false }],
  }
}
