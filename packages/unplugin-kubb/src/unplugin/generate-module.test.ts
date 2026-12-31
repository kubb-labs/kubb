import path from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import type { UserConfig } from '@kubb/core'
import { describe, expect, test } from 'vitest'
import { createSchemaPlugin, schemaAdapter } from './testing.ts'
import { generateModule, resolveInput, selectConfig } from './generate-module.ts'

describe('generateModule', () => {
  test('merges the output of every plugin into one module without imports between them', async () => {
    const config: UserConfig = {
      output: { path: './gen' },
      adapter: schemaAdapter,
      plugins: [createSchemaPlugin('a'), createSchemaPlugin('b', 'a')],
    }
    const { text, errors } = await generateModule({ root: '/app/src', input: '/app/src/pet.openapi.yaml', config })

    expect(errors).toStrictEqual([])
    expect(text).toContain('export type a_Pet = { id: number }')
    expect(text).toContain('export type a_Tag = { id: number }')
    expect(text).toContain('export const b_Pet: a_Pet = { id: 1 }')
    expect(text).not.toMatch(/^import /m)
  })

  test('merges a plugin configured with an explicit directory output too', async () => {
    const plugin = { ...createSchemaPlugin('a'), options: { output: { path: 'a', mode: 'directory' } } }
    const { text } = await generateModule({
      root: '/app/src',
      input: '/app/src/pet.openapi.yaml',
      config: { output: { path: './gen' }, adapter: schemaAdapter, plugins: [plugin] },
    })

    expect(text).toContain('export type a_Pet = { id: number }')
  })

  test('bundles the external refs of an inline spec from root and returns the files read', async () => {
    const root = path.resolve(import.meta.dirname, '../../../adapter-oas/mocks')
    const input = {
      openapi: '3.0.3',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { $ref: './external/pet.yaml' } } },
    }
    const { errors, sources } = await generateModule({
      root,
      input,
      config: { output: { path: './gen' }, adapter: adapterOas({ validate: false }), plugins: [createSchemaPlugin('a')] },
    })

    expect(errors).toStrictEqual([])
    expect(sources).toStrictEqual([path.join(root, 'external/pet.yaml')])
  })

  test('reports a missing external ref file at its key and still returns it', async () => {
    const root = path.resolve(import.meta.dirname, '../../../adapter-oas/mocks')
    const input = { openapi: '3.0.3', info: { title: 'Pets', version: '1.0.0' }, paths: {}, components: { schemas: { Pet: { $ref: './missing.yaml' } } } }
    const { errors, sources } = await generateModule({
      root,
      input,
      config: { output: { path: './gen' }, adapter: adapterOas({ validate: false }), plugins: [createSchemaPlugin('a')] },
    })

    expect(errors).toMatchObject([{ code: 'KUBB_REF_NOT_FOUND', location: { kind: 'schema', pointer: '#/components/schemas/Pet' } }])
    expect(sources).toStrictEqual([path.join(root, 'missing.yaml')])
  })
})

describe('selectConfig', () => {
  test('picks the config whose input is the spec, resolved like Kubb from cwd and root, else one without input', () => {
    const pets = { input: './specs/pet.openapi.yaml', output: { path: './gen' } }
    const stores = { root: 'specs', input: './store.openapi.yaml', output: { path: './gen' } }
    const importOnly = { output: { path: './gen' } }

    expect(selectConfig({ configs: [pets, stores, importOnly], fileName: '/app/specs/store.openapi.yaml', cwd: '/app' })).toBe(stores)
    expect(selectConfig({ configs: [pets, stores, importOnly], fileName: '/app/other.openapi.yaml', cwd: '/app' })).toBe(importOnly)
    expect(selectConfig({ configs: [], fileName: '/app/specs/pet.openapi.yaml', cwd: '/app' })).toBeUndefined()
  })

  test('counts an empty input as no input', () => {
    const pets = { input: './specs/pet.openapi.yaml', output: { path: './gen' } }
    const empty = { input: '', output: { path: './gen' } }

    expect(selectConfig({ configs: [pets, empty], fileName: '/app/other.openapi.yaml', cwd: '/app' })).toBe(empty)
  })
})

describe('resolveInput', () => {
  test('resolves a path from cwd and root, and returns undefined for a URL, an empty string, or inline data', () => {
    const output = { path: './gen' }

    expect(resolveInput({ root: 'specs', input: './pet.openapi.yaml', output }, '/app')).toBe('/app/specs/pet.openapi.yaml')
    expect(resolveInput({ input: 'https://example.com/openapi.json', output }, '/app')).toBeUndefined()
    expect(resolveInput({ input: '', output }, '/app')).toBeUndefined()
    expect(resolveInput({ input: { openapi: '3.0.3' }, output }, '/app')).toBeUndefined()
  })
})
