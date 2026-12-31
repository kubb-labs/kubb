import { describe, expect, it } from 'vitest'
import { resolveServerUrl, toInputServers } from './server.ts'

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
})

describe('toInputServers', () => {
  it('keeps the OpenAPI 3.2 server name', () => {
    expect(toInputServers([{ url: 'https://api.example.com', name: 'production' }, { url: 'https://staging.example.com' }])).toStrictEqual([
      { url: 'https://api.example.com', name: 'production', description: undefined },
      { url: 'https://staging.example.com', description: undefined },
    ])
  })
})
