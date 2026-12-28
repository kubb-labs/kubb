import type { ast } from '@kubb/kit'

/**
 * HTTP methods that count as operations on an OpenAPI path item. Other keys
 * (`parameters`, `summary`, `$ref`, vendor extensions) are skipped when iterating operations.
 * `query` is the OpenAPI 3.2 field for the HTTP QUERY method (RFC 10008).
 */
export const SUPPORTED_METHODS: ReadonlySet<string> = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'])

/**
 * The keywords of JSON Schema, from draft 4 to 2020-12. Any other keyword, such as one a spec adds, only describes a schema.
 */
export const schemaKeywords: ReadonlySet<string> = new Set([
  '$ref',
  '$defs',
  'definitions',
  '$schema',
  '$id',
  'id',
  '$anchor',
  '$dynamicRef',
  '$dynamicAnchor',
  '$recursiveRef',
  '$recursiveAnchor',
  '$comment',
  '$vocabulary',
  'type',
  'enum',
  'const',
  'multipleOf',
  'maximum',
  'exclusiveMaximum',
  'minimum',
  'exclusiveMinimum',
  'maxLength',
  'minLength',
  'pattern',
  'maxItems',
  'minItems',
  'uniqueItems',
  'maxContains',
  'minContains',
  'maxProperties',
  'minProperties',
  'required',
  'dependentRequired',
  'dependentSchemas',
  'dependencies',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  'prefixItems',
  'items',
  'additionalItems',
  'contains',
  'properties',
  'patternProperties',
  'additionalProperties',
  'propertyNames',
  'unevaluatedItems',
  'unevaluatedProperties',
  'format',
  'contentEncoding',
  'contentMediaType',
  'contentSchema',
  'title',
  'description',
  'default',
  'deprecated',
  'readOnly',
  'writeOnly',
  'examples',
])

/**
 * Set of JSON Schema keywords that prevent a schema fragment from being inlined during `allOf` flattening.
 *
 * A fragment that contains any of these keys carries structural meaning of its own and must stay as a separate
 * intersection member rather than being merged into the parent.
 */
export const structuralKeys = new Set(['properties', 'items', 'additionalProperties', 'oneOf', 'anyOf', 'allOf', 'not'] as const)

/**
 * The 2020-12 validation keywords for the length of a string.
 */
export const lengthKeys: ReadonlySet<string> = new Set(['minLength', 'maxLength'])

/**
 * The 2020-12 validation keywords for a string: its length and `pattern`.
 */
export const stringKeys: ReadonlySet<string> = new Set([...lengthKeys, 'pattern'])

/**
 * The 2020-12 validation keywords for a number.
 */
export const numericKeys: ReadonlySet<string> = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'])

/**
 * The 2020-12 validation keywords that limit the items of an array. An array, not a set, so callers index a schema with the typed keys.
 */
const arrayLimitKeys = ['minItems', 'maxItems', 'uniqueItems'] as const

/**
 * The keywords that only apply to an array: its limits and `contains`.
 */
export const arrayKeywords = [...arrayLimitKeys, 'contains'] as const

/**
 * Keywords that narrow a string, number or array value, so a `$ref` or one-member `allOf` can merge them into its target.
 */
export const narrowingKeys: ReadonlySet<string> = new Set(['format', ...stringKeys, ...numericKeys, ...arrayLimitKeys])

/**
 * Formats `convertFormat` maps to a dedicated type without going through `formatMap`:
 * `int64`, `uint64` and the date/time family. Keep this in sync with the `convertFormat`
 * special-cases in `converters/scalar.ts`. `isHandledFormat` reads it so the
 * `KUBB_UNSUPPORTED_FORMAT` diagnostic and the parser agree on what is handled.
 */
export const specialCasedFormats: ReadonlySet<string> = new Set(['int64', 'uint64', 'date-time', 'date', 'time'])

/**
 * Formats that describe a number, whether they resolve through `formatMap` or through the
 * `convertFormat` special cases. On a `type: 'string'` schema these do not make the value a
 * number: gRPC-gateway and other ProtoJSON producers send 64-bit integers as JSON strings.
 *
 * @see https://protobuf.dev/programming-guides/json/#int64-strings
 */
export const numericFormats: ReadonlySet<string> = new Set(['int32', 'int64', 'uint64', 'float', 'double'])

/**
 * Static map from `format` strings to Kubb `SchemaType` values.
 *
 * Lists formats whose AST type differs from the `type` field, plus string formats that
 * `KUBB_UNSUPPORTED_FORMAT` should not flag.
 * Formats that depend on runtime options (`int64`, `date-time`, `date`, `time`) are handled
 * separately in the parser. `ipv4` and `ipv6` map to their own dedicated schema types.
 * `uri-reference`, `iri`, `iri-reference`, `hostname` and `idn-hostname` map to `'string'`: a relative
 * reference, a Unicode IRI or a bare host name is not a URL, so a `'url'` validator would reject valid
 * values. `base64url`, `jwt`, `ulid`, `iban` and `duration` map to `'string'` because plugins check
 * them by `format`.
 */
export const formatMap = {
  uuid: 'uuid',
  email: 'email',
  'idn-email': 'email',
  uri: 'url',
  'uri-reference': 'string',
  iri: 'string',
  'iri-reference': 'string',
  url: 'url',
  ipv4: 'ipv4',
  ipv6: 'ipv6',
  hostname: 'string',
  'idn-hostname': 'string',
  binary: 'blob',
  byte: 'string',
  base64url: 'string',
  jwt: 'string',
  ulid: 'string',
  iban: 'string',
  duration: 'string',
  // Numeric formats override the `type` because format is more specific.
  // See https://json-schema.org/draft/2020-12/draft-bhutton-json-schema-validation-00#rfc.section.7
  int32: 'integer',
  float: 'number',
  double: 'number',
} as const satisfies Record<string, ast.SchemaType>

/**
 * The `formatMap` entry for `format`. Reads own keys only, so `constructor` or `toString` never match.
 */
export function getFormatType(format: string): (typeof formatMap)[keyof typeof formatMap] | undefined {
  const formats: Record<string, (typeof formatMap)[keyof typeof formatMap]> = formatMap
  return Object.hasOwn(formats, format) ? formats[format] : undefined
}

/**
 * Vendor extension keys that attach human-readable labels to enum values, checked in priority order.
 */
export const enumExtensionKeys = ['x-enumNames', 'x-enum-varnames'] as const

/**
 * Vendor extension keys that attach human-readable descriptions to enum values, checked in priority order.
 */
export const enumDescriptionKeys = ['x-enumDescriptions', 'x-enum-descriptions'] as const
