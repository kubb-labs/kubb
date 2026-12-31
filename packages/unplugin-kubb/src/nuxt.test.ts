import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'

type Hook = (...args: Array<never>) => unknown
type Nuxt = { options: { rootDir: string }; hook: (name: string, hook: Hook) => void }
type NuxtModule = { setup: (options: UnpluginKubbOptions, nuxt: Nuxt) => void }

const kit = vi.hoisted(() => ({
  addWebpackPlugin: vi.fn<(plugin: () => unknown, options?: object) => void>(),
  addRspackPlugin: vi.fn<(plugin: () => unknown, options?: object) => void>(),
  defineNuxtModule: (module: unknown) => module,
}))
const generateOnce = vi.hoisted(() => vi.fn<(options: UnpluginKubbOptions) => Promise<void>>())

vi.mock('@nuxt/kit', () => kit)
vi.mock('./unplugin/unplugin-factory.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./unplugin/unplugin-factory.ts')>()),
  generateOnce,
}))

const config = { input: './petStore.yaml', output: { path: './gen' } }

/** Runs the module's `setup` and returns the hooks it adds to Nuxt, by name. */
async function setup(): Promise<Map<string, Hook>> {
  const hooks = new Map<string, Hook>()
  const { default: module } = await import('./nuxt.ts')
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `defineNuxtModule` is mocked to return its definition.
  ;(module as unknown as NuxtModule).setup({ config }, { options: { rootDir: '/app' }, hook: (name, hook) => hooks.set(name, hook) })

  return hooks
}

/** Calls the hook the module added as `name`. */
function callHook(hooks: Map<string, Hook>, name: string, ...args: Array<unknown>): unknown {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each test passes the arguments its hook takes.
  return (hooks.get(name) as ((...args: Array<unknown>) => unknown) | undefined)?.(...args)
}

const names = (plugins: unknown) => [plugins].flat(Infinity).map((plugin) => (plugin as { name?: string } | undefined)?.name)

describe('nuxt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('generates once before the builds start, with the config lookup at the root of the app', async () => {
    const hooks = await setup()

    expect(generateOnce).not.toHaveBeenCalled()

    await callHook(hooks, 'build:before')

    expect(generateOnce).toHaveBeenCalledExactlyOnceWith({ cwd: '/app', config })
  })

  test('adds the spec import loader to the Vite config every environment shares', async () => {
    const viteConfig = { plugins: [{ name: 'existing' }] }

    callHook(await setup(), 'vite:extend', { config: viteConfig })

    expect(names(viteConfig.plugins)).toStrictEqual(['existing', 'unplugin-kubb:import'])
  })

  test('adds the spec import loader to the Rollup build of Nitro', async () => {
    const nitroConfig = { rollupConfig: { plugins: [{ name: 'existing' }] } }

    callHook(await setup(), 'nitro:config', nitroConfig)

    expect(names(nitroConfig.rollupConfig.plugins)).toStrictEqual(['unplugin-kubb:import', 'existing'])
  })

  test('adds a plugin to every webpack and Rspack build', async () => {
    await setup()

    expect(kit.addWebpackPlugin).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    expect(kit.addRspackPlugin).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
  })
})
