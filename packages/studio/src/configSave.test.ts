import type { LookupAddress } from 'node:dns'
import dns from 'node:dns/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPrivateUrlInput } from './configSave.ts'

// The one overload `isPrivateUrlInput` calls, so a stub can answer with a list of addresses.
const resolver: { lookup: (hostname: string, options: { all: true }) => Promise<Array<LookupAddress>> } = dns

afterEach(() => {
  vi.restoreAllMocks()
})

function resolvesTo(...addresses: Array<string>) {
  return vi.spyOn(resolver, 'lookup').mockResolvedValue(addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))
}

describe('isPrivateUrlInput', () => {
  it.each([
    ['a file path', './openapi.yaml'],
    ['inline content', 'openapi: 3.1.0'],
    ['an ssh git input', 'git+git@example.com:acme/api.git#main:openapi.yaml'],
  ])('passes %s without a lookup', async (_label, input) => {
    const lookup = resolvesTo('10.0.0.5')

    await expect(isPrivateUrlInput(input)).resolves.toBe(false)
    expect(lookup).not.toHaveBeenCalled()
  })

  it.each([
    ['a private IPv4 address', 'http://10.0.0.5/openapi.yaml', true],
    ['the cloud metadata address', 'http://169.254.169.254/latest/meta-data', true],
    ['an IPv6 loopback address', 'http://[::1]:3000/openapi.yaml', true],
    ['a public IPv4 address', 'https://93.184.216.34/openapi.yaml', false],
  ])('checks %s without a lookup', async (_label, input, expected) => {
    const lookup = resolvesTo('93.184.216.34')

    await expect(isPrivateUrlInput(input)).resolves.toBe(expected)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('passes a hostname that resolves to public addresses only', async () => {
    const lookup = resolvesTo('93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946')

    await expect(isPrivateUrlInput('https://example.com/openapi.yaml')).resolves.toBe(false)
    expect(lookup).toHaveBeenCalledWith('example.com', { all: true })
  })

  it.each([
    ['a private address', ['10.0.0.5']],
    ['one private address among public ones', ['93.184.216.34', '127.0.0.1']],
    ['no address', []],
  ])('refuses a hostname that resolves to %s', async (_label, addresses) => {
    resolvesTo(...addresses)

    await expect(isPrivateUrlInput('https://internal.example.com/openapi.yaml')).resolves.toBe(true)
  })

  it('refuses a hostname that does not resolve, and checks the host of a git URL', async () => {
    const lookup = vi.spyOn(resolver, 'lookup').mockRejectedValue(new Error('ENOTFOUND'))

    await expect(isPrivateUrlInput('git+https://missing.example.com/api.git#main:openapi.yaml')).resolves.toBe(true)
    expect(lookup).toHaveBeenCalledWith('missing.example.com', { all: true })
  })
})
