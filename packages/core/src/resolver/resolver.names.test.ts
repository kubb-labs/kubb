import { describe, expect, test } from 'vitest'
import { Resolver } from './resolver.ts'

describe('resolver name reservations', () => {
  test('reuses an allocation for equivalent readonly array keys', () => {
    const resolver = new Resolver({ pluginName: 'types' })
    const key = ['operation', 'POST', '/containers', 'body'] as const
    resolver.reserveNames(['CreateContainerBody'])

    expect(resolver.resolveName({ key, name: 'CreateContainerBody' })).toBe('CreateContainerBody2')
    expect(resolver.resolveName({ key: [...key], name: 'CreateContainerBody' })).toBe('CreateContainerBody2')
  })

  test.each([
    { label: 'segment boundaries', first: ['operation', 'a:b', 'c'], second: ['operation', 'a', 'b:c'] },
    { label: 'string versus array', first: '["operation"]', second: ['operation'] },
  ])('distinguishes keys by $label', ({ first, second }) => {
    const resolver = new Resolver({ pluginName: 'types' })
    expect(resolver.resolveName({ key: first, name: 'Pet' })).toBe('Pet')
    expect(resolver.resolveName({ key: second, name: 'Pet' })).toBe('Pet2')
    expect(resolver.resolveName({ key: first, name: 'Pet' })).toBe('Pet')
  })

  test('dedupes file names apart from identifiers', () => {
    const resolver = new Resolver({ pluginName: 'hooks' })

    expect(resolver.resolveName({ key: ['query', 'a'], name: 'usePetList' })).toBe('usePetList')
    expect(resolver.resolveName({ key: ['file', 'a'], name: 'usePetList', scope: 'file' })).toBe('usePetList')
    expect(resolver.resolveName({ key: ['file', 'b'], name: 'usePetList', scope: 'file' })).toBe('usePetList2')
    expect(resolver.resolveName({ key: ['file', 'a'], name: 'usePetList', scope: 'file' })).toBe('usePetList')
  })

  test('compares normalized identifiers without applying casing twice to the returned name', () => {
    const resolver = new Resolver({ pluginName: 'types' })
    const normalize = (name: string) => `Api${name.toLowerCase()}`
    resolver.reserveNames(['Apistatus', 'Apistatus2'])

    expect(resolver.resolveName({ key: 'first:enum', name: 'Status', normalize })).toBe('Status3')
    expect(resolver.resolveName({ key: 'second:enum', name: 'STATUS', normalize })).toBe('STATUS4')
    expect(resolver.resolveName({ key: 'first:enum', name: 'Status', normalize })).toBe('Status3')
  })

  test('keeps allocations isolated between resolvers and merges', () => {
    const base = new Resolver({ pluginName: 'types' })
    base.reserveNames(['Pet'])
    expect(base.resolveName({ key: 'operation', name: 'Pet' })).toBe('Pet2')

    const first = Resolver.merge(base)
    const second = Resolver.merge(base)
    expect(first.resolveName({ key: 'operation', name: 'Pet' })).toBe('Pet')
    first.reserveNames(['Store'])
    expect(second.resolveName({ key: 'operation', name: 'Store' })).toBe('Store')
    expect(base.resolveName({ key: 'operation', name: 'Pet' })).toBe('Pet2')
  })
})
