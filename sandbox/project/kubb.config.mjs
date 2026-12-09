import { defineConfig } from 'kubb/config'

// Plain JavaScript, so the guest loads it without a TypeScript transform. The page sends the spec with each run.
export default defineConfig({
  root: '.',
  input: './openapi.yaml',
  output: {
    path: './src/gen',
    clean: true,
  },
  reporters: [],
  plugins: [],
})
