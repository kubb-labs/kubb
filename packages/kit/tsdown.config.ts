import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({ entry: { index: 'src/index.ts', testing: 'src/testing.ts' }, bundled: ['api-ref-bundler', 'js-yaml', 'json-crawl'] }),
)
