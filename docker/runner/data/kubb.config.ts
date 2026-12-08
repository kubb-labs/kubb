import { defineConfig } from 'kubb/config'

export default defineConfig({
  root: '.',
  input: './openapi.yaml',
  output: {
    path: './src/gen',
    clean: true,
  },
  plugins: [],
})
