import { isObject, pickStrings, unescapePointerToken } from '@internals/utils'
import type { ast } from '@kubb/kit'
import type { Refs } from '@kubb/schema-json'
import type { Document, SecuritySchemeObject } from '../document/document.ts'

const SCHEME_POINTER = '#/components/securitySchemes/'
const API_KEY_LOCATIONS: ReadonlySet<string> = new Set(['header', 'query', 'cookie'])

function isApiKeyLocation(location: string): location is 'header' | 'query' | 'cookie' {
  return API_KEY_LOCATIONS.has(location)
}

function getApiKey({ name, in: location }: SecuritySchemeObject): ast.AuthCredential | undefined {
  if (!name || !location || !isApiKeyLocation(location)) return undefined

  return { type: 'apiKey', in: location, name }
}

function getHttp({ scheme, bearerFormat }: SecuritySchemeObject): ast.AuthCredential | undefined {
  if (!scheme) return undefined

  return { type: 'http', scheme: scheme.toLowerCase(), ...(bearerFormat && { bearerFormat }) }
}

function pickScopes(scopes: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(scopes).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

function getOauth2({ flows, oauth2MetadataUrl }: SecuritySchemeObject): ast.AuthCredential {
  const entries = Object.entries(flows ?? {}).map(([name, flow]) => {
    const urls = pickStrings(flow, ['authorizationUrl', 'deviceAuthorizationUrl', 'tokenUrl', 'refreshUrl'])
    const scopes: unknown = flow?.scopes
    return [name, { ...urls, ...(isObject(scopes) && { scopes: pickScopes(scopes) }) }] as const
  })

  return { type: 'oauth2', flows: Object.fromEntries(entries), ...(oauth2MetadataUrl && { metadataUrl: oauth2MetadataUrl }) }
}

function getCredential(scheme: SecuritySchemeObject): ast.AuthCredential | undefined {
  if (scheme.type === 'apiKey') return getApiKey(scheme)
  if (scheme.type === 'http') return getHttp(scheme)
  if (scheme.type === 'openIdConnect') return { type: 'openIdConnect', ...(scheme.openIdConnectUrl && { url: scheme.openIdConnectUrl }) }
  if (scheme.type === 'oauth2') return getOauth2(scheme)

  return scheme.type === 'mutualTLS' ? { type: 'mutualTLS' } : undefined
}

/**
 * Maps `components.securitySchemes` to `AuthScheme` entries, leaving out a scheme a client cannot place.
 */
export function toAuthSchemes(schemes: Record<string, unknown> | undefined, refs: Refs): Array<ast.AuthScheme> {
  return Object.entries(schemes ?? {}).flatMap(([name, value]) => {
    const scheme = refs.deref<SecuritySchemeObject>(value)
    const credential = scheme && getCredential(scheme)
    if (!scheme || !credential) return []
    return [
      {
        name,
        ...(scheme.description && { description: scheme.description }),
        ...(scheme.deprecated && { deprecated: true }),
        credential,
      },
    ]
  })
}

/**
 * Maps security requirements to `AuthRequirement` entries. A 3.2 URI key becomes the scheme name.
 */
export function toAuthRequirements(requirements: unknown, document: Document): Array<ast.AuthRequirement> | undefined {
  if (!Array.isArray(requirements)) return undefined
  const schemes = document.components?.securitySchemes ?? {}
  const toName = (key: string) => {
    const index = key.indexOf(SCHEME_POINTER)
    return Object.hasOwn(schemes, key) || index === -1 ? key : unescapePointerToken(key.slice(index + SCHEME_POINTER.length))
  }

  return requirements
    .filter((requirement): requirement is Record<string, unknown> => !!requirement && typeof requirement === 'object')
    .map((requirement) =>
      Object.entries(requirement).map(([key, scopes]) => ({
        scheme: toName(key),
        ...(Array.isArray(scopes) && scopes.length && { scopes: scopes.map(String) }),
      })),
    )
}
