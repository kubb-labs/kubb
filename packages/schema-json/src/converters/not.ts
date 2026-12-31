import { ast } from '@kubb/kit'
import type { SchemaObject } from '../schema/schema-object.ts'
import { createNode } from '../schema/create-node.ts'
import type { ConvertContext } from '../schema/convert-context.ts'
import { resolveUnionMembers } from './sibling-properties.ts'

/**
 * `not`, `contains` and the `if`/`then`/`else` branches check a value and are not its type, so a subschema without a
 * type accepts every value there. A `void` from `emptySchemaType` or `unknownType` would reject them all, so it becomes
 * `unknown`, also behind a `$ref`.
 */
export function acceptAnyValue(node: ast.SchemaNode): ast.SchemaNode {
  return ast.node.transform(node, {
    schema: (child) => {
      if (child.type === ast.schema.types.void) return { ...child, type: ast.schema.types.unknown, primitive: 'unknown' }
      if (ast.ref.getSchema(child).type === ast.schema.types.void) return ast.factory.createSchema({ type: ast.schema.types.unknown })
      return undefined
    },
  })
}

/** Converts `{ ...rest, not: X }` into `intersection[rest, not[X]]`; a bare `required` inside `not` borrows the outer `properties`. */
export function convertNot({ schema, name, nullable, defaultValue, parse }: ConvertContext): ast.SchemaNode {
  // The parser reads the conditionals of `schema` onto the intersection, so `rest` leaves them out.
  const {
    not,
    if: _if,
    then: _then,
    else: _else,
    dependentRequired: _required,
    dependentSchemas: _schemas,
    ...rest
  } = schema as SchemaObject & { not: SchemaObject }
  const [subschema] = resolveUnionMembers([not], (rest.properties ?? {}) as Record<string, unknown>) as [SchemaObject]
  const notNode = ast.factory.createSchema({ type: ast.schema.types.not, members: [acceptAnyValue(parse({ schema: subschema }))] })
  const parsedRest = parse({ schema: rest, name })
  // A schema with only `not` allows every value the negation leaves, and the properties of `rest` keep their own type.
  const restNode: ast.SchemaNode =
    parsedRest.type === ast.schema.types.void ? { ...parsedRest, type: ast.schema.types.unknown, primitive: 'unknown' } : parsedRest

  return createNode({ schema, name, nullable, defaultValue }, { type: ast.schema.types.intersection, members: [restNode, notNode] })
}
