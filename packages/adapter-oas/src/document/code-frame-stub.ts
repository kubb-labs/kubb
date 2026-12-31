/**
 * Stands in for `@readme/better-ajv-errors` in the build. `validateSpec` turns code frames off, so
 * `@readme/openapi-parser` never calls it, and bundling the real one would add its JSON parser and
 * `@babel/code-frame` for nothing.
 */
// oxlint-disable-next-line import/no-default-export -- replaces a module that the parser imports by its default export
export default function betterAjvErrors(): never {
  throw new Error('Code frames are not part of this build of @kubb/adapter-oas.')
}
