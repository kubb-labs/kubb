import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    testTimeout: 30_000,
    exclude: ['**/node_modules/**', '**/dist/**', '**/mocks/**', '**/*.bench.ts'],
    server: {
      deps: {
        // Keep the TypeScript compiler external so Vite never runs it through
        // import-analysis. Its bundle ships a sourceMappingURL without a .map,
        // which Vite 8.1.1 fails to read.
        external: ['typescript'],
      },
    },
    coverage: {
      exclude: [
        '**/dist/**',
        '**/mocks/**',
        '**/examples/**',
        '**/docs/**',
        '**/configs/**',
        '**/scripts/**',
        '**/index.ts',
        '**/types.ts',
        '**/jsx-runtime.ts',
        '**/bin/**',
        // Excluded from coverage, so codecov.yml has no component for these two packages.
        '**/packages/cli/**',
        '**/packages/kubb/**',
        '**/tests/**',
        '**/coverage/**',
        '**/__snapshots__/**',
        '**/packages/*/test?(s)/**',
        '**/*.d.ts',
        'test?(s)/**',
        'test?(-*).?(c|m)[jt]s?(x)',
        '**/*{.,-}{test,spec}.?(c|m)[jt]s?(x)',
        '**/__tests__/**',
        '**/*.bench.ts',
        '**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsdown,build}.config.*',
        '**/.rc.{?(c|m)js,yml}',
      ],
    },
  },
  resolve: {
    tsconfigPaths: true,
  },
})
