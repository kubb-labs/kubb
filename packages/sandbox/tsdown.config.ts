import { defineConfig } from 'tsdown'

// Browser code only, so one ESM build without the Node shims and CommonJS of `packageBuilds`.
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: 'esm',
  platform: 'browser',
  sourcemap: true,
  fixedExtension: false,
  dts: { tsconfig: '../../tsconfig.dts.json' },
})
