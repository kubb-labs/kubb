// Their values are data, not schemas: an `enum` or `const` can hold an object that looks like a schema.
const dataKeys = new Set(['example', 'examples', 'default', 'enum', 'const', 'links'])

/**
 * Whether `key` of an OpenAPI object or a schema holds data that Kubb leaves as written. A name in a map such as `properties` is no key.
 */
export function isDataKey(key: string): boolean {
  return dataKeys.has(key) || key.startsWith('x-')
}
