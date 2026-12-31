import { defineConfig } from 'tsdown'
import { packageBuilds } from '../../configs/tsdown.ts'

export default defineConfig(
  packageBuilds({
    bundled: [
      '@clack/core',
      '@clack/prompts',
      '@gunshi/plugin',
      '@gunshi/plugin-dryrun',
      'fast-string-truncated-width',
      'fast-string-width',
      'fast-wrap-ansi',
      'gunshi',
      'package-manager-detector',
      'sisteransi',
      'tinyexec',
      'verkit',
    ],
  }),
)
