import { adapterOas } from '@kubb/adapter-oas'
import { DEFAULT_ADAPTER } from '@kubb/core/internal'
import type { CLIOptions, ConfigGenerateResult, GenerateResult, UserConfig } from '@kubb/core'
import { createMockedAdapter, createMockedPlugin } from '@kubb/core/testing'
import { describe, expect, expectTypeOf, test } from 'vitest'
import { createKubb } from './index.ts'
import { defineConfig } from './config.ts'

type Resolved = UserConfig | Array<UserConfig>
type ConfigShape = Resolved | Promise<Resolved> | ((cli: CLIOptions) => Promise<Resolved>)
type ExplicitFieldRow = { field: string; partial: Partial<UserConfig>; pick: (config: UserConfig) => unknown; value: unknown }
type ConfigShapeRow = { shape: string; config: ConfigShape; count: number }

const minimal = { input: 'spec.yaml', output: { path: './gen' } } satisfies UserConfig

function resolve(partial: Partial<UserConfig> = {}): UserConfig {
  return defineConfig({ ...minimal, ...partial } as UserConfig) as UserConfig
}

async function settle(config: ConfigShape): Promise<Array<UserConfig>> {
  const resolved = await (typeof config === 'function' ? config({}) : config)

  return Array.isArray(resolved) ? resolved : [resolved]
}

describe('defineConfig', () => {
  test('keeps the plugins as they are', () => {
    const resolved = resolve({ plugins: [createMockedPlugin({ name: 'custom', options: {} })] })

    expect(resolved.plugins?.map((plugin) => plugin.name)).toStrictEqual(['custom'])
  })

  const adapter = createMockedAdapter()
  const barrel = { type: 'all' } as const

  const explicitFields: Array<ExplicitFieldRow> = [
    { field: 'adapter', partial: { adapter }, pick: (config) => config.adapter, value: adapter },
    { field: 'output.barrel', partial: { output: { path: './gen', barrel } }, pick: (config) => config.output.barrel, value: barrel },
  ]

  test.each(explicitFields)('preserves an explicit $field', ({ partial, pick, value }) => {
    expect(pick(resolve(partial))).toStrictEqual(value)
  })

  const shapes: Array<ConfigShapeRow> = [
    { shape: 'an object', config: defineConfig({ ...minimal }), count: 1 },
    { shape: 'an array', config: defineConfig([{ ...minimal }, { ...minimal }]), count: 2 },
    { shape: 'a function', config: defineConfig(() => ({ ...minimal })), count: 1 },
    { shape: 'a promise', config: defineConfig(Promise.resolve({ ...minimal })), count: 1 },
  ]

  test.each(shapes)('adds the adapter when config is $shape', async ({ config, count }) => {
    const configs = await settle(config)

    expect(configs).toHaveLength(count)
    for (const resolved of configs) {
      // The config loader resolves `root` from the config's folder, so `defineConfig` leaves it unset.
      expect(resolved.root).toBeUndefined()
      expect(resolved.adapter?.name).toBe('oas')
      // `createKubb` fills in the rest.
      expect(resolved.plugins).toBeUndefined()
      expect(resolved.output).toStrictEqual({ path: './gen' })
    }
  })

  test('adds the adapter the config editor names as the default', () => {
    expect(DEFAULT_ADAPTER).toBe('@kubb/adapter-oas')
    expect(resolve().adapter?.name).toBe(adapterOas().name)
  })

  // The config loader names these with `KUBB_INVALID_CONFIG`, which it cannot do when `defineConfig` throws on them first.
  test.each([
    { shape: 'undefined from a function', config: defineConfig(() => undefined as never), expected: undefined },
    { shape: 'null', config: defineConfig(null as never), expected: null },
    { shape: 'an array with null', config: defineConfig([null as never]), expected: [null] },
  ])('hands $shape to the config loader as it is', async ({ config, expected }) => {
    expect(await (typeof config === 'function' ? config({}) : config)).toStrictEqual(expected)
  })
})

describe('defineConfig types', () => {
  test('reports unknown keys and keeps the inferred shape', () => {
    // @ts-expect-error unknown key
    defineConfig({ ...minimal, notAField: true })
    // @ts-expect-error unknown output key inside the array form
    defineConfig([{ input: 'spec.yaml', output: { path: './gen', badOut: 1 } }])

    expectTypeOf(defineConfig({ ...minimal })).toEqualTypeOf<UserConfig<string>>()
    expectTypeOf(defineConfig([{ ...minimal }])).toEqualTypeOf<Array<UserConfig<string>>>()
    expectTypeOf(defineConfig(() => ({ ...minimal }))).toEqualTypeOf<(cli: CLIOptions) => Promise<UserConfig<string>>>()
    expectTypeOf(defineConfig(Promise.resolve([{ ...minimal }]))).toEqualTypeOf<Promise<Array<UserConfig<string>>>>()
  })
})

describe('createKubb', () => {
  test('adds the adapter and fills in the other defaults', () => {
    const kubb = createKubb({ ...minimal })

    expect(kubb.config.adapter?.name).toBe('oas')
    expect(kubb.config.plugins).toStrictEqual([])
    expect(kubb.config.output).toStrictEqual({ path: './gen', write: true, barrel: false, format: false, lint: false, defaultBanner: 'simple' })
  })

  test('applies them to every config of an array, and yields a result for each', async () => {
    const adapter = createMockedAdapter()
    const output = { path: './gen', write: false }
    const [first, second] = await Array.fromAsync(
      createKubb([
        { ...minimal, output },
        { ...minimal, output, adapter },
      ]).generate(),
    )

    expect(first?.kubb.config.adapter?.name).toBe('oas')
    expect(second?.kubb.config.adapter).toBe(adapter)
  })

  test('types generate() as a promise for one config and as a loop for an array', () => {
    expectTypeOf(createKubb({ ...minimal }).generate).returns.toEqualTypeOf<Promise<GenerateResult>>()
    expectTypeOf(createKubb([{ ...minimal }]).generate).returns.toEqualTypeOf<AsyncGenerator<ConfigGenerateResult, void, void>>()
  })
})
