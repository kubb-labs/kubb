import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'
import { packageBuild } from '../../configs/tsdown.ts'

// `internal` and `internal/terminal` hold the code the CLI, Kubb Studio, and the bundler plugin share. They are entries, so it ships once.
// `parser` is its own entry, so the other Kubb packages import the one bundled copy of `yuku`.
// `#wasm` is the import `yuku` reads its inlined WebAssembly from, 2.2 MB that `src/typescript/parser-wasm.ts` replaces.
export default defineConfig(
  packageBuild({
    entry: {
      index: 'src/index.ts',
      parser: 'src/typescript/parser.ts',
      internal: 'src/internal/index.ts',
      'internal/terminal': 'src/internal/terminal/index.ts',
    },
    external: ['vitest'],
    bundled: [
      '@clack/core',
      '@clack/prompts',
      'fast-string-truncated-width',
      'fast-string-width',
      'fast-wrap-ansi',
      'gunshi',
      'sisteransi',
      'tinyexec',
      'verkit',
      'yuku',
      'zod',
    ],
    alias: { '#wasm': fileURLToPath(new URL('./src/typescript/parser-wasm.ts', import.meta.url)) },
  }),
)
