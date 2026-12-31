import { ast } from '@kubb/kit'
import { getExternalDocs, pickExtensions } from './schema-checks.ts'
import { extractExamples } from './schema-shape.ts'
import type { ConvertContext } from './convert-context.ts'

/**
 * The `schema`/`name`/`nullable`/`defaultValue` slice of a context, the only part
 * {@link createNode} needs to fill in a node's shared base fields.
 */
export type NodeBaseContext = Pick<ConvertContext, 'schema' | 'name' | 'nullable' | 'defaultValue'>

/**
 * Builds a schema node from a converter's base context plus its type-specific fields. Every
 * converter needs the same metadata fields (`title`, `description`, `examples`, ...) alongside
 * whatever makes its node distinct; this folds both into one call.
 */
export function createNode({ schema, name, nullable, defaultValue }: NodeBaseContext, extras: ast.CreateSchemaInput): ast.SchemaNode {
  return ast.factory.createSchema({
    name,
    nullable,
    title: schema.title,
    description: schema.description,
    deprecated: schema.deprecated,
    readOnly: schema.readOnly,
    writeOnly: schema.writeOnly,
    default: defaultValue,
    examples: extractExamples(schema),
    format: schema.format,
    externalDocs: getExternalDocs(schema.externalDocs),
    extensions: pickExtensions(schema),
    ...extras,
  })
}
