import { describe, expect, it } from 'vitest'
import type { Document } from '../document/document.ts'
import { resolveBaseUrl, resolveServerUrl, toInputServers } from './server.ts'

describe('resolveServerUrl', () => {
  it('replaces variables from the override, falling back to the variable default', () => {
    expect(
      resolveServerUrl(
        {
          url: 'https://{env}.api.example.com/{version}',
          variables: { env: { default: 'dev', enum: ['dev', 'prod'] }, version: { default: 'v1' } },
        },
        { env: 'prod' },
      ),
    ).toBe('https://prod.api.example.com/v1')
  })

  it('throws when an override value is not in the allowed enum list', () => {
    expect(() =>
      resolveServerUrl(
        {
          url: 'https://{env}.api.example.com',
          variables: { env: { default: 'dev', enum: ['dev', 'prod'] } },
        },
        { env: 'staging' },
      ),
    ).toThrow("Invalid server variable value 'staging' for 'env'")
  })

  it('leaves the placeholder of a variable that is null', () => {
    const variables = { env: null } as unknown as Record<string, { default: string }>

    expect(resolveServerUrl({ url: 'https://{env}.api.example.com', variables })).toBe('https://{env}.api.example.com')
  })
})

describe('resolveBaseUrl', () => {
  const document = { openapi: '3.1.0', info: { title: 'Test', version: '1.0.0' }, servers: [{ url: 'https://api.example.com' }] } as Document

  it('gives undefined when no server index is set or the index has no server', () => {
    expect(resolveBaseUrl({ document })).toBeUndefined()
    expect(resolveBaseUrl({ document, server: { index: 3 } })).toBeUndefined()
    expect(resolveBaseUrl({ document, server: { index: 0 } })).toBe('https://api.example.com')
  })
})

describe('toInputServers', () => {
  it('keeps the OpenAPI 3.2 server name', () => {
    expect(toInputServers([{ url: 'https://api.example.com', name: 'production' }, { url: 'https://staging.example.com' }])).toStrictEqual([
      { url: 'https://api.example.com', name: 'production', description: undefined },
      { url: 'https://staging.example.com', description: undefined },
    ])
  })
})
