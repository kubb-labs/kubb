export { applyOptionality } from '../optionality.ts'
export { schemaTypes as types } from '../constants.ts'
export { narrowSchema as narrow } from '../guards.ts'
export { findSchema as find } from '../visitor.ts'
export { getEmbeddedJson } from './embeddedJson.ts'
export { is } from './is.ts'
export type { IsOptions, SchemaFollow, SchemaKind } from './is.ts'
export {
  getSchemaLiteralValues as getLiterals,
  inferDiscriminatorPropertyName as inferDiscriminator,
  resolveSchemaProperties as findProperties,
} from '../utils/schemaProperties.ts'
