import { defineMacro } from '../authoring.ts'
import { Url } from '../url.ts'

/**
 * Renames path parameters and their `{placeholder}` to the camelCase names from {@link Url.toParamNames}. An operation with
 * a `matrix` path parameter is left alone.
 *
 * @example
 * ```ts
 * const next = ast.macro.apply(node, [macroCamelCasePathParams])
 * ```
 */
export const macroCamelCasePathParams = defineMacro({
  name: 'camel-case-path-params',
  operation(node) {
    // A `matrix` value is sent as `;name=value`, so renaming would change the request.
    if (!node.path || node.parameters.some((param) => param.in === 'path' && param.style === 'matrix')) return undefined
    const names = Url.toParamNames(node.path)

    return {
      ...node,
      path: node.path.replace(/\{([^}]+)\}/g, (_match, name: string) => `{${names.get(name) ?? name}}`),
      parameters: node.parameters.map((param) => (param.in === 'path' && names.has(param.name) ? { ...param, name: names.get(param.name)! } : param)),
    }
  },
})
