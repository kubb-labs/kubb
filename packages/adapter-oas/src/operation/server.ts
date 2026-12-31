import { type ast, Diagnostics } from '@kubb/kit'
import type { Document, ServerObject, ServerVariableObject } from '../document/document.ts'

/**
 * Selects which entry in the spec's `servers` array becomes the base URL and
 * supplies values for its `{variable}` placeholders.
 */
export type ServerOptions = {
  /**
   * Index into the `servers` array from your OpenAPI spec. Most projects pick
   * `0` for the primary server. Omit to leave `baseURL` undefined.
   */
  index?: number | undefined
  /**
   * Override values for `{variable}` placeholders in the selected server URL.
   * Variables you do not provide use their `default` value from the spec.
   */
  variables?: Record<string, string> | undefined
}

/**
 * Reads the server URL from the document's `servers` array at `server.index`,
 * interpolating any `server.variables` into the URL template.
 *
 * Returns `undefined` when `server.index` is omitted or out of range.
 *
 * @example Resolve the first server
 * `resolveBaseUrl({ document, server: { index: 0 } })`
 *
 * @example Override a path variable
 * `resolveBaseUrl({ document, server: { index: 0, variables: { version: 'v2' } } })`
 */
export function resolveBaseUrl({ document, server }: { document: Document; server?: ServerOptions | undefined }): string | undefined {
  const index = server?.index
  const entry = index !== undefined ? document.servers?.at(index) : undefined

  return entry?.url ? resolveServerUrl(entry, server?.variables) : undefined
}

/**
 * Replaces `{variable}` placeholders in an OpenAPI server URL with provided values.
 * Resolution order: `overrides[key]` → `variable.default` → left unreplaced.
 * Throws if an override value is not in the variable's `enum` list.
 *
 * @example
 * ```ts
 * resolveServerUrl(
 *   { url: 'https://{env}.api.example.com', variables: { env: { default: 'dev', enum: ['dev', 'prod'] } } },
 *   { env: 'prod' },
 * )
 * // 'https://prod.api.example.com'
 * ```
 */
export function resolveServerUrl(server: ServerObject, overrides?: Record<string, string>): string {
  if (!server.variables) {
    return server.url
  }

  let url = server.url
  // The document is outside input, so a variable that is `null` counts as one with no default.
  for (const [key, variable] of Object.entries<ServerVariableObject | null>(server.variables)) {
    const value = overrides?.[key] ?? (variable?.default != null ? String(variable.default) : undefined)
    if (value === undefined) {
      continue
    }

    if (variable?.enum?.length && !variable.enum.some((e: unknown) => String(e) === value)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidServerVariable,
        severity: 'error',
        message: `Invalid server variable value '${value}' for '${key}' when resolving ${server.url}. Valid values are: ${variable.enum.join(', ')}.`,
        help: `Use one of the allowed enum values, or drop the enum on the '${key}' server variable.`,
        location: { kind: 'document', pointer: '#/servers' },
      })
    }

    url = url.replaceAll(`{${key}}`, value)
  }

  return url
}

type InputServerVariable = NonNullable<ast.InputServer['variables']>[string]

/**
 * Writes the `default` and `enum` values of a server variable as strings, since YAML reads a value such as `default: 8443` as a number.
 */
function toInputServerVariable(variable: ServerVariableObject | null): InputServerVariable {
  const { default: defaultValue, enum: values, ...rest } = variable ?? {}

  return {
    ...rest,
    ...(defaultValue != null && { default: String(defaultValue) }),
    ...(Array.isArray(values) && { enum: values.map(String) }),
  }
}

/**
 * Maps OpenAPI servers to `InputServer` entries: drops entries without a `url` and fills `{variable}` defaults.
 */
export function toInputServers(servers: Array<ServerObject>): Array<ast.InputServer> {
  return servers
    .filter((entry) => entry.url)
    .map((server) => {
      const { url, name, description, variables } = server
      const inputVariables = Object.entries(variables ?? {}).map(([key, variable]) => [key, toInputServerVariable(variable)] as const)
      const declared = { ...(name !== undefined && { name }), ...(inputVariables.length > 0 && { variables: Object.fromEntries(inputVariables) }) }
      try {
        return { url: resolveServerUrl(server), description, ...declared }
      } catch {
        return { url, description, ...declared }
      }
    })
}
