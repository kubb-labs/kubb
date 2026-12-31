import type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'
import vitePlugin from './vite.ts'

// Only the slice of Astro's `astro:config:setup` params the integration touches, so `astro` is not a dependency.
type AstroSetupParams = { config: { vite: { plugins?: Array<unknown> } } }

export default (options: UnpluginKubbOptions): { name: string; hooks: { 'astro:config:setup': (astro: AstroSetupParams) => void } } => ({
  name: 'unplugin-kubb',
  hooks: {
    'astro:config:setup': (astro) => {
      astro.config.vite.plugins ||= []
      astro.config.vite.plugins.push(vitePlugin(options))
    },
  },
})
