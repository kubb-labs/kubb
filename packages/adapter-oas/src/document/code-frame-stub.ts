/**
 * Stands in for `@readme/better-ajv-errors` in the build. `validateSpec` turns code frames off, so
 * `@readme/openapi-parser` never calls it, and bundling the real one would add its JSON parser and
 * `@babel/code-frame` for nothing.
 */
export default function betterAjvErrors(): never {
  throw new Error('Code frames are not part of this build of @kubb/adapter-oas.')
}
