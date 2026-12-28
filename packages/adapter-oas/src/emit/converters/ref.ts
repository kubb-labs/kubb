import { ast } from '@kubb/kit'
import { SCHEMA_REF_PREFIX } from '../../constants.ts'
import { isLegacyDocument, pickExtensions } from '../../oas.ts'
import { createNode } from '../node.ts'
import type { ConvertContext } from '../parseSchema.ts'
import { parseNarrowed } from './narrowing.ts'

/**
 * Parses `{ $ref, ...keywords }` with the keywords merged into the target, or returns `undefined` to keep the reference.
 */
export function convertNarrowedRef({ schema, name, parse, refs, document }: ConvertContext): ast.SchemaNode | undefined {
  // Swagger 2.0 and OpenAPI 3.0 ignore keywords next to a `$ref`. OpenAPI 3.1 follows JSON Schema, which applies them.
  if (isLegacyDocument(document)) return undefined
  const { $ref, ...keywords } = schema

  return parseNarrowed({ member: { $ref: $ref! }, keywords, name, parse, refs })
}

/**
 * Converts a `$ref` schema into a `RefSchemaNode`.
 *
 * The resolved schema is stored in `node.schema`. Usage-site sibling fields
 * (description, readOnly, nullable, etc.) are stored directly on the ref node.
 * Use `ast.ref.mergeSchema(node)` in printers to get a merged view of both.
 * Circular refs are detected in `refs.resolveNode` and leave `schema` as `null`.
 */
export function convertRef({ schema, name, nullable, defaultValue, document, parse, refs, renames }: ConvertContext): ast.SchemaNode {
  const refPath = schema.$ref
  const resolvedSchema = refPath ? refs.resolveNode(refPath, parse) : null
  const ctx = { schema, name, nullable, defaultValue }

  // A `$ref` to a component the document never defines (a malformed spec) would otherwise emit an
  // import to a module that is never generated, leaving the output uncompilable. Fall back to
  // `unknown` so the rest of the schema still resolves. Only do this for a document that declares a
  // component registry — a registry-less fragment (e.g. a minimal `parse` call) parses refs
  // leniently, since the target is expected to live outside the fragment.
  // A circular ref still resolves, so only a `$ref` to a component the spec never declares is missing.
  if (refPath && document.components && refs.resolve(refPath, { report: false }) === null) {
    return createNode(ctx, { type: ast.schema.types.unknown })
  }

  // A target outside `components.schemas` is never emitted as its own file, so inline it. A circular
  // ref leaves `resolvedSchema` null and still becomes a ref node.
  if (refPath && !refPath.startsWith(SCHEMA_REF_PREFIX) && resolvedSchema) {
    return ast.factory.createSchema({
      ...resolvedSchema,
      title: schema.title ?? resolvedSchema.title,
      description: schema.description ?? resolvedSchema.description,
      deprecated: schema.deprecated ?? resolvedSchema.deprecated,
      readOnly: schema.readOnly ?? resolvedSchema.readOnly,
      writeOnly: schema.writeOnly ?? resolvedSchema.writeOnly,
      default: defaultValue ?? resolvedSchema.default,
      name: name ?? resolvedSchema.name,
      nullable: nullable ?? resolvedSchema.nullable,
      extensions: pickExtensions({ ...resolvedSchema.extensions, ...schema }),
    })
  }

  const targetName = renames?.get(schema.$ref!)

  return createNode(ctx, {
    type: ast.schema.types.ref,
    name: ast.ref.getName(schema.$ref!),
    ref: schema.$ref,
    ...(targetName ? { targetName } : {}),
    schema: resolvedSchema,
  })
}
