import type { UnpluginKubbOptions } from './unpluginFactory.ts'
import vitePlugin from './vite.ts'

/** @deprecated Import `kubb/astro` instead. Removed in Kubb v6. */
export default (options: UnpluginKubbOptions) => ({
  name: 'unplugin-kubb',
  hooks: {
    // Only the slice of Astro's `astro:config:setup` params the integration touches, so `astro` is not a dependency.
    'astro:config:setup': (astro: { config: { vite: { plugins?: Array<unknown> } } }) => {
      astro.config.vite.plugins ||= []
      astro.config.vite.plugins.push(vitePlugin(options))
    },
  },
})
