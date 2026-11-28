import { describe, expect, it, vi } from 'vitest'

const kit = vi.hoisted(() => ({
  added: [] as Array<{ bundler: string; plugin: unknown; options: unknown }>,
}))

vi.mock('@nuxt/kit', () => ({
  defineNuxtModule: (definition: unknown) => definition,
  addVitePlugin: (factory: () => unknown, options: unknown) => void kit.added.push({ bundler: 'vite', plugin: factory(), options }),
  addWebpackPlugin: (factory: () => unknown, options: unknown) => void kit.added.push({ bundler: 'webpack', plugin: factory(), options }),
  addRspackPlugin: (factory: () => unknown, options: unknown) => void kit.added.push({ bundler: 'rspack', plugin: factory(), options }),
}))
vi.mock('@nuxt/schema', () => ({}))

const { default: astro } = await import('./astro.ts')
const { default: nuxt } = await import('./nuxt.ts')

describe('nuxt module', () => {
  it('adds the plugin to every bundler for the client production build only', () => {
    const module = nuxt as unknown as { meta: { configKey: string }; setup: (options: unknown, nuxt: unknown) => void }

    module.setup({ config: './kubb.config.ts' }, {})

    expect(module.meta.configKey).toBe('unpluginKubb')
    expect(kit.added.map(({ bundler }) => bundler)).toStrictEqual(['vite', 'webpack', 'rspack'])
    // The server build reads what the client build generated, and the dev server skips generation.
    for (const { plugin, options } of kit.added) {
      expect(options).toStrictEqual({ dev: false, server: false })
      expect(plugin).toBeTruthy()
    }
  })
})

describe('astro integration', () => {
  it('adds the Vite plugin, creating the plugin list when the config has none', () => {
    const integration = astro({ config: './kubb.config.ts' })
    const empty: { config: { vite: { plugins?: Array<unknown> } } } = { config: { vite: {} } }
    const existing = { config: { vite: { plugins: ['other'] as Array<unknown> } } }

    integration.hooks['astro:config:setup'](empty)
    integration.hooks['astro:config:setup'](existing)

    expect(integration.name).toBe('unplugin-kubb')
    expect(empty.config.vite.plugins).toHaveLength(1)
    expect(existing.config.vite.plugins).toHaveLength(2)
    expect(existing.config.vite.plugins[0]).toBe('other')
  })
})
