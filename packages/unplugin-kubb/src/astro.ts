import type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'
import vitePlugin from './vite.ts'

// Only the slice of Astro's `astro:config:setup` params the integration touches, so `astro` is not a dependency.
type AstroSetup = { updateConfig: (config: { vite: { plugins: Array<unknown> } }) => unknown }

export default (options?: UnpluginKubbOptions): { name: string; hooks: { 'astro:config:setup': (astro: AstroSetup) => void } } => ({
  name: 'unplugin-kubb',
  hooks: {
    'astro:config:setup': ({ updateConfig }) => {
      updateConfig({ vite: { plugins: [vitePlugin(options)] } })
    },
  },
})
