import { fileURLToPath } from 'node:url'
import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    entry: { index: 'src/index.ts', 'validate-worker': 'src/document/validate-worker.ts' },
    dtsEntry: { index: 'src/index.ts' },
    // `validateSpec` turns code frames off, so the printer and what it imports are never reached.
    alias: { '@readme/better-ajv-errors': fileURLToPath(new URL('./src/document/code-frame-stub.ts', import.meta.url)) },
    bundled: [
      '@readme/openapi-parser',
      '@readme/openapi-schemas',
      '@scalar/helpers',
      '@scalar/openapi-upgrader',
      'ajv',
      'ajv-draft-04',
      'fast-deep-equal',
      'fast-uri',
      'json-schema-traverse',
    ],
  }),
)
