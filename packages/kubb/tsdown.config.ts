import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    entry: {
      index: 'src/index.ts',
      config: 'src/config.ts',
      kit: 'src/kit.ts',
      'kit/testing': 'src/kit/testing.ts',
      jsx: 'src/jsx.ts',
      'jsx/jsx-runtime': 'src/jsx/jsx-runtime.ts',
      'jsx/jsx-dev-runtime': 'src/jsx/jsx-dev-runtime.ts',
      astro: 'src/astro.ts',
      esbuild: 'src/esbuild.ts',
      farm: 'src/farm.ts',
      nuxt: 'src/nuxt.ts',
      rolldown: 'src/rolldown.ts',
      rollup: 'src/rollup.ts',
      rspack: 'src/rspack.ts',
      vite: 'src/vite.ts',
      webpack: 'src/webpack.ts',
    },
  }),
)
