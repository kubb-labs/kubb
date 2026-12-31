import { beforeEach, describe, expect, test, vi } from 'vitest'

type PluginOptions = { dev?: boolean; build?: boolean; server?: boolean; client?: boolean }
type AddPlugin = (plugin: () => unknown, options?: PluginOptions) => void
type NuxtModule = { setup: (options: object, nuxt: { options: { dev: boolean; rootDir: string } }) => void }
type Build = { dev: boolean; server: boolean }

const kit = vi.hoisted(() => ({
  addVitePlugin: vi.fn<AddPlugin>(),
  addWebpackPlugin: vi.fn<AddPlugin>(),
  addRspackPlugin: vi.fn<AddPlugin>(),
  defineNuxtModule: (module: unknown) => module,
}))

vi.mock('@nuxt/kit', () => kit)
// webpack and Rspack get one opaque plugin instance, so name each entry to tell which one the module adds.
vi.mock('./webpack.ts', () => ({ default: () => 'generate and import' }))
vi.mock('./rspack.ts', () => ({ default: () => 'generate and import' }))
vi.mock('unplugin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('unplugin')>()),
  createWebpackPlugin: () => () => 'import',
  createRspackPlugin: () => () => 'import',
}))

/** Runs the module's `setup` for a Nuxt in dev or build mode. */
async function setup({ dev }: { dev: boolean }): Promise<void> {
  const { default: module } = await import('./nuxt.ts')
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `defineNuxtModule` is mocked to return its definition.
  ;(module as unknown as NuxtModule).setup({ config: { input: './petStore.yaml', output: { path: './gen' } } }, { options: { dev, rootDir: '/app' } })
}

/** The plugins `add` registered for one build of Nuxt, the way `@nuxt/kit` scopes them. */
function pluginsOf(add: typeof kit.addVitePlugin, { dev, server }: Build): Array<unknown> {
  return add.mock.calls
    .filter(([, options = {}]) => {
      const { dev: inDev = true, build: inBuild = true, server: inServer = true, client: inClient = true } = options

      return (dev ? inDev : inBuild) && (server ? inServer : inClient)
    })
    .flatMap(([plugin]) => plugin())
}

const builds: Array<Build & { name: string; vite: Array<string>; bundler: Array<string> }> = [
  { name: 'the client build', dev: false, server: false, vite: ['unplugin-kubb', 'unplugin-kubb:import'], bundler: ['generate and import'] },
  { name: 'the server build', dev: false, server: true, vite: ['unplugin-kubb:import'], bundler: ['import'] },
  { name: 'the dev client', dev: true, server: false, vite: ['unplugin-kubb:import'], bundler: ['import'] },
  { name: 'the dev server', dev: true, server: true, vite: ['unplugin-kubb:import'], bundler: ['import'] },
]

describe('nuxt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test.each(builds)('generates only in the client build and loads imported specs everywhere: $name', async ({ vite, bundler, ...build }) => {
    await setup(build)

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Vite entry returns its plugin objects.
    expect(pluginsOf(kit.addVitePlugin, build).map((plugin) => (plugin as { name: string }).name)).toStrictEqual(vite)
    expect(pluginsOf(kit.addWebpackPlugin, build)).toStrictEqual(bundler)
    expect(pluginsOf(kit.addRspackPlugin, build)).toStrictEqual(bundler)
  })
})
