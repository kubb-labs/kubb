import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

// `parser` is its own entry, so the other Kubb packages import the one bundled copy of `yuku`.
// `#wasm` is the import `yuku` reads its inlined WebAssembly from, 2.2 MB that `src/typescript/parser-wasm.ts` replaces.
export default defineConfig(
  packageBuild({
    entry: { index: 'src/index.ts', parser: 'src/typescript/parser.ts' },
    external: ['vitest'],
    bundled: ['tinyexec', 'verkit', 'yuku', 'zod'],
    alias: { '#wasm': fileURLToPath(new URL('./src/typescript/parser-wasm.ts', import.meta.url)) },
  }),
)
