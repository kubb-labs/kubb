import { resolve } from 'node:path'
import { generationFailure, toPackageName } from '@internals/shared'
import { getErrorMessage, readIfExists, relativeStoragePath } from '@internals/utils'
import { type Config, Diagnostics, type GitInputOptions, type Hookable, Kubb, type KubbHooks, readInstalledPackages, resolveMeta, type Run } from '@kubb/core'
import type { BuildFiles } from './pack.ts'

// Plugins whose output a build carries without depending on the plugin package.
const BUNDLED_DEPENDENCIES = ['@kubb/plugin-barrel']

export type GenerateOptions = {
  /** Every entry of the project's Kubb config, generated like `kubb generate`: formatter, linter, and `output.postGenerate` included. */
  configs: Array<Config>
  hooks?: Hookable<KubbHooks>
  run?: Run
  signal?: AbortSignal
  git?: GitInputOptions
}

export type GeneratedBuild = {
  /** Generated files keyed by their path relative to the project root. */
  files: BuildFiles
  /** The installed version of each plugin package the configs use, for the package's `peerDependencies`. */
  peerDependencies: Record<string, string>
}

/** Reads back what each config wrote, keyed by its path relative to the config `root`. */
async function generateFiles({ configs, hooks, run, signal, git }: GenerateOptions): Promise<BuildFiles> {
  // A build packs what is on disk after the formatter and linter ran, so every entry writes.
  const buildConfigs = configs.map((config) => ({ ...config, output: { ...config.output, write: true } }))
  const failures: Array<unknown> = []
  // Each package path with the file on disk it comes from.
  const sources = new Map<string, string>()

  // A failing entry does not stop the others, like `kubb generate`, so one run reports every failure.
  for await (const { success, error, diagnostics, files, kubb } of Kubb.generate(buildConfigs, { hooks, run, signal, git })) {
    if (!success) {
      failures.push(error ?? generationFailure(diagnostics))
      continue
    }

    const { root } = kubb.config
    for (const file of files) {
      const path = relativeStoragePath({ root, filePath: file.path })
      const source = resolve(root, path)
      const owner = sources.get(path)
      if (owner && owner !== source)
        throw new Diagnostics.Error({
          code: Diagnostics.code.studioBuildFailed,
          severity: 'error',
          message: `Build has two generated files at "${path}": "${owner}" and "${source}"`,
          help: 'Give the config entries the same `root`, or output paths that do not overlap.',
        })

      sources.set(path, source)
    }
  }

  // Nothing is published from a partial generation.
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, failures.map(getErrorMessage).join('\n'))

  return Object.fromEntries(
    await Promise.all(
      [...sources].map(async ([path, source]) => {
        const content = await readIfExists(source)
        if (content === null)
          throw new Diagnostics.Error({
            code: Diagnostics.code.internalError,
            severity: 'error',
            message: `The generation listed ${path} but did not keep its content`,
          })

        return [path, content] as const
      }),
    ),
  )
}

/**
 * The installed version of each plugin package `configs` use. Throws for a plugin package that is not installed,
 * since the package would declare no version for it.
 */
async function resolvePeerDependencies(configs: Array<Config>): Promise<Record<string, string>> {
  const pluginNames = [...new Set(configs.flatMap((config) => config.plugins.map((plugin) => resolveMeta(plugin).name)))]
  const roots = [...new Set(configs.map((config) => config.root))]
  const installed = (
    await Promise.all(roots.map((root) => readInstalledPackages({ root, packages: pluginNames.map(toPackageName), resolveFrom: ['kubb'] })))
  ).flat()
  // A third-party plugin is found by the manifest its package ships, as `@kubb/plugin-x` only names a built-in.
  const packageOf = (name: string) => installed.find(({ manifest }) => manifest?.kind === 'plugin' && manifest.name === name)?.package ?? toPackageName(name)
  const names = [...new Set(pluginNames.map(packageOf))]
  const peerDependencies = Object.fromEntries(installed.flatMap(({ package: name, version }) => (names.includes(name) && version ? [[name, version]] : [])))
  const missing = names.filter((name) => !(name in peerDependencies) && !BUNDLED_DEPENDENCIES.includes(name))
  if (missing.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependencies: ${missing.join(', ')}`,
      help: 'Install the listed plugin packages in the project.',
    })

  return peerDependencies
}

/** Generates every config entry, as `kubb generate` does, and returns the files with the plugin versions they need. */
export async function generate(options: GenerateOptions): Promise<GeneratedBuild> {
  const files = await generateFiles(options)
  const peerDependencies = await resolvePeerDependencies(options.configs)

  return { files, peerDependencies }
}
