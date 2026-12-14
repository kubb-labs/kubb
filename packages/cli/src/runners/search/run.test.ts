import { rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProject, registryEntry, registryIndex, stubFetch } from '../../__tests__/registryFixture.ts'
import { searchExtensions } from './run.ts'

let cwd: string | undefined

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (cwd) await rm(cwd, { recursive: true, force: true })
})

describe('kubb search', () => {
  it('returns the extensions that match every word, sorted by id and marked when installed', async () => {
    cwd = await createProject({ '@acme/kubb-plugin-zod': { version: '1.0.0' } })
    stubFetch({
      body: registryIndex([
        registryEntry({ name: 'plugin-zod', version: '1.2.0', manifest: { displayName: 'Zod', description: 'Zod schemas. From your spec.' } }),
        registryEntry({ name: 'plugin-faker', version: '2.0.0', manifest: { description: 'Faker data that matches your Zod schemas.' } }),
        registryEntry({ name: 'plugin-ts', version: '3.0.0', manifest: { description: 'TypeScript types.' } }),
      ]),
    })

    expect(await searchExtensions({ query: 'ZOD schemas', cwd, registry: 'https://registry.test' })).toStrictEqual([
      { id: 'acme/plugin-faker', version: '2.0.0', description: 'Faker data that matches your Zod schemas', installed: false },
      { id: 'acme/plugin-zod', version: '1.2.0', description: 'Zod schemas', installed: true },
    ])
  })

  it('returns no rows when a word matches nothing', async () => {
    cwd = await createProject({})
    stubFetch({ body: registryIndex([registryEntry({ name: 'plugin-zod', version: '1.2.0' })]) })

    expect(await searchExtensions({ query: 'zod graphql', cwd, registry: 'https://registry.test' })).toStrictEqual([])
  })
})
