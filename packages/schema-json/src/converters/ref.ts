import { defined } from '@internals/utils'
import { ast } from '@kubb/kit'
import { pickExtensions } from '../schema/schema-checks.ts'
import { createNode } from '../context/create-node.ts'
import type { ConvertContext } from '../context/convert-context.ts'
import { parseNarrowed } from './narrowing.ts'

/**
 * Parses `{ $ref, ...keywords }` with the keywords merged into the target, or returns `undefined` to keep the reference.
 */
export function convertNarrowedRef({ schema, name, parse, refs, isLegacy }: ConvertContext): ast.SchemaNode | undefined {
  // Swagger 2.0 and OpenAPI 3.0 ignore keywords next to a `$ref`. OpenAPI 3.1 follows JSON Schema, which applies them.
  if (isLegacy) return undefined
  const { $ref, ...keywords } = schema

  return parseNarrowed({ member: { $ref: defined($ref) }, keywords, name, parse, refs })
}

/**
 * Converts a `$ref` schema into a `RefSchemaNode`.
 *
 * `ast.ref.getTarget(node)` gives the resolved schema. Usage-site sibling fields
 * (description, readOnly, nullable, etc.) are stored directly on the ref node.
 * Use `ast.ref.mergeSchema(node)` in printers to get a merged view of both.
 * Circular refs are detected in `refs.resolveNode` and have no target.
 */
export function convertRef({ schema, name, nullable, defaultValue, definitions, parse, refs, renames }: ConvertContext): ast.SchemaNode {
  const refPath = schema.$ref
  const resolvedSchema = refPath ? refs.resolveNode(refPath, parse) : undefined
  const ctx = { schema, name, nullable, defaultValue }

  // A `$ref` to a schema the spec never defines (a malformed spec) would otherwise emit an
  // import to a module that is never generated, leaving the output uncompilable. Fall back to
  // `unknown` so the rest of the schema still resolves. Only do this for a spec with named schemas: a
  // fragment without them, such as a minimal `parse` call, expects the target outside the fragment.
  // A circular ref still resolves, so only a `$ref` to a component the spec never declares is missing.
  if (refPath && definitions && refs.resolve(refPath, { report: false }) == null) {
    return createNode(ctx, { type: ast.schema.types.unknown })
  }

  // A target that is not a named schema is never emitted as its own file, so inline it. A circular
  // ref leaves `resolvedSchema` undefined and still becomes a ref node.
  if (refPath && !refPath.startsWith(refs.schemaPrefix) && resolvedSchema) {
    return ast.factory.createSchema({
      ...resolvedSchema,
      title: schema.title ?? resolvedSchema.title,
      description: schema.description ?? resolvedSchema.description,
      deprecated: schema.deprecated ?? resolvedSchema.deprecated,
      readOnly: schema.readOnly ?? resolvedSchema.readOnly,
      writeOnly: schema.writeOnly ?? resolvedSchema.writeOnly,
      default: schema.default === undefined ? resolvedSchema.default : defaultValue,
      name: name ?? resolvedSchema.name,
      nullable: nullable ?? resolvedSchema.nullable,
      extensions: pickExtensions({ ...resolvedSchema.extensions, ...schema }),
    })
  }

  const targetName = renames?.get(defined(schema.$ref))

  return createNode(ctx, {
    type: ast.schema.types.ref,
    name: ast.ref.getName(defined(schema.$ref)),
    ref: schema.$ref,
    ...(targetName ? { targetName } : {}),
    schema: resolvedSchema,
  })
}
