export { applyOptionality } from '../optionality.ts'
export { schemaTypes as types } from '../node-kinds.ts'
export { narrowSchema as narrow } from '../guards.ts'
export { findSchema as find } from '../visitor.ts'
export { getEmbeddedJson } from '../schema/embedded-json.ts'
export { is } from '../schema/is.ts'
export type { IsOptions, SchemaFollow, SchemaKind } from '../schema/is.ts'
export {
  getSchemaLiteralValues as getLiterals,
  inferDiscriminatorPropertyName as inferDiscriminator,
  resolveSchemaProperties as findProperties,
} from '../schema/schema-properties.ts'
