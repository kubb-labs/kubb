import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(packageBuilds({ bundled: ['api-ref-bundler', 'js-yaml', 'json-crawl'] }))
