export { applyOptionality } from '../nodes/optionality.ts'
export { schemaTypes as types } from '../nodes/node-kinds.ts'
export { narrowSchema as narrow } from '../nodes/guards.ts'
export { findSchema as find } from '../traverse/visitor.ts'
export { getEmbeddedJson } from '../schema/embedded-json.ts'
export { is } from '../schema/is.ts'
export type { IsOptions, SchemaFollow, SchemaKind } from '../schema/is.ts'
export {
  getSchemaLiteralValues as getLiterals,
  inferDiscriminatorPropertyName as inferDiscriminator,
  resolveSchemaProperties as findProperties,
} from '../schema/schema-properties.ts'
