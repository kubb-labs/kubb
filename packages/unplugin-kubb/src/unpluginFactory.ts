import path from 'node:path'
import { createCliReporter, type Diagnostic, Diagnostics, Hookable, Kubb, type KubbHooks, logLevel, type ProblemDiagnostic, type UserConfig } from '@kubb/core'
import { findConfigFile, loadConfigFile } from '@internals/shared'
import { applyDefaults } from '@internals/shared/defaults'
import type { UnpluginFactory } from 'unplugin'
import { generateModule, resolveInput, selectConfig } from './generateModule.ts'
import { stripTypes } from './stripTypes.ts'

export type UnpluginKubbOptions = {
  /**
   * Kubb config passed to the unplugin entry point. When not set, the plugin loads
   * `kubb.config.*` the way the Kubb CLI finds it, from the current working directory up.
   */
  config?: UserConfig
}

/**
 * @deprecated Use `UnpluginKubbOptions` instead.
 */
export type Options = UnpluginKubbOptions

/** Spec files an import loads as a module, the extensions `openapi-import` registers too. A config's `input` file loads whatever its name. */
const specFilePattern = /\.openapi\.ya?ml$/

/** Ends the virtual id of a JSON spec module under Vite, so its JSON plugin skips it. */
const jsonModuleSuffix = '.kubb.js'

/** The spec file behind a module id, without the virtual prefix and suffix that a JSON spec gets under Vite. */
const toSpecFile = (id: string) => (id.startsWith('\0') && id.endsWith(jsonModuleSuffix) ? id.slice(1, -jsonModuleSuffix.length) : id)

/**
 * Builds the Kubb unplugin for every unplugin bundler. `unplugin-kubb` runs the Kubb build once for
 * each config with an `input` (only during `build` under Vite), and `unplugin-kubb:import` loads an
 * imported config `input` file, or a {@link specFilePattern} file, as one module. Without `config`, it loads `kubb.config.*`.
 */
export const unpluginFactory: UnpluginFactory<UnpluginKubbOptions | undefined, true> = (options, meta) => {
  const name = 'unplugin-kubb' as const
  const hooks = new Hookable<KubbHooks>()
  const reporter = createCliReporter()

  hooks.hook('kubb:generation:end', ({ config, diagnostics = [], filesCreated = 0, status = 'success', hrStart = process.hrtime() }) =>
    reporter.report({ config, diagnostics, filesCreated, status, hrStart }, { logLevel: logLevel.info }),
  )

  // The summary only lists a build's diagnostics, so a warning raised outside one, such as schemas the configs define differently, prints here.
  hooks.hook('kubb:warn', ({ message, info }) => console.warn(`[${name}] ${[message, info].filter(Boolean).join(' ')}`))

  // Throw: webpack, Rspack, esbuild, and Farm contexts have no `this.error`. Keep the problem's code,
  // help and location, so the bundler shows the same diagnostic.
  const fail = (problem: ProblemDiagnostic | undefined, message: string) =>
    new Diagnostics.Error({ ...(problem ?? { code: Diagnostics.code.unknown, severity: 'error' }), message: `[${name}] ${message}` })

  async function loadConfigs(): Promise<Array<UserConfig>> {
    if (options?.config) return [options.config]

    const file = findConfigFile()
    if (!file) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.configNotFound,
        severity: 'error',
        message: `[${name}] Config is not set`,
        help: 'Pass your Kubb config as the `config` option of the plugin, or add a `kubb.config.ts`.',
        location: { kind: 'config' },
      })
    }
    return loadConfigFile<UserConfig>({ file, cli: {} })
  }

  // A missing config fails the import that needs it, so only a config that exists and fails to load is worth a warning at the start.
  function warnConfigFailed(error: unknown): void {
    if (Diagnostics.isError(error) && error.diagnostic.code === Diagnostics.code.configNotFound) return
    console.warn(
      [`[${name}] Could not load the Kubb config. Imports of spec files fail until you fix it.`, ...Diagnostics.format(Diagnostics.from(error))].join('\n'),
    )
  }

  // Loaded once per instance, like the generation below: restart the build after editing the config file.
  let loaded: Promise<Array<UserConfig>> | undefined
  const loadConfigsOnce = () => (loaded ??= loadConfigs())

  async function runBuild() {
    const configs = (await loadConfigsOnce()).filter((config) => config.input).map(applyDefaults)
    // Every config builds, so a failing one does not hide the others' output or errors. The first failure fails the host build.
    let failed: Array<Diagnostic> | undefined
    for await (const { success, diagnostics } of Kubb.generate(configs, { hooks })) {
      if (!success) failed ??= diagnostics
    }
    if (!failed) return

    const failedCount = Diagnostics.failedPlugins(failed).length
    const firstError = failed.filter(Diagnostics.isProblem).find((diagnostic) => diagnostic.severity === 'error')
    throw fail(firstError, failedCount > 0 ? `Build Error with ${failedCount} failed plugins` : (firstError?.message ?? 'Build failed'))
  }

  // The `input` files of every config, so an import of one loads as a spec module whatever its name.
  let inputs = new Set<string>()

  // A rerun with `output.clean` loops webpack and Rspack watchers, so generate once per instance.
  let generation: Promise<void> | undefined

  return [
    {
      name,
      enforce: 'pre',
      apply: meta.framework === 'vite' ? 'build' : undefined,
      async buildStart() {
        generation ??= runBuild().catch((error: unknown) => {
          generation = undefined
          throw error
        })
        await generation
      },
    },
    {
      name: `${name}:import`,
      enforce: 'pre',
      // `loadInclude` cannot wait, so the configs are read here first. A missing config fails the import that needs it, not the start.
      async buildStart() {
        const configs = await loadConfigsOnce().catch((error: unknown) => {
          warnConfigFailed(error)
          return []
        })
        inputs = new Set(configs.map((config) => resolveInput(config, process.cwd())).filter((input) => input !== undefined))
      },
      // Vite 7 and older run their JSON plugin on every `.json` id and ignore `moduleType`, so a JSON input gets a virtual id.
      vite: {
        async resolveId(source, importer) {
          if (!source.endsWith('.json')) return null
          const resolved = await this.resolve(source, importer, { skipSelf: true })
          return resolved && inputs.has(resolved.id) ? `\0${resolved.id}${jsonModuleSuffix}` : null
        },
      },
      loadInclude: (moduleId) => {
        const id = toSpecFile(moduleId)
        return inputs.has(path.resolve(id)) || specFilePattern.test(id)
      },
      // The loaded module is JavaScript whatever the spec extension, so esbuild must not pick a `.json` loader.
      esbuild: { loader: 'js' },
      async load(moduleId) {
        const id = toSpecFile(moduleId)
        try {
          const config = selectConfig({ configs: await loadConfigsOnce(), fileName: id, cwd: process.cwd() })
          if (!config) {
            throw new Diagnostics.Error({
              code: Diagnostics.code.unknown,
              severity: 'error',
              message: `[${name}] No Kubb config applies to ${id}`,
              help: 'Set `input` of a config to this spec, or add a config without `input` to serve every imported spec.',
              location: { kind: 'config' },
            })
          }
          const { text, errors } = await generateModule({ root: path.dirname(id), input: id, config })
          if (errors.length) throw fail(errors[0], `${id}: ${errors[0]!.message}`)

          // Bundlers do not strip types from a `.yaml` module, so hand them JavaScript.
          // `moduleType` keeps Rolldown and Vite from parsing a `.json` spec module as JSON.
          return { code: stripTypes(text, `${id}.ts`), moduleType: 'js' }
        } catch (error) {
          // unplugin's webpack and Rspack loader never settles when `load` throws, so report the error instead.
          if (meta.framework !== 'webpack' && meta.framework !== 'rspack') throw error
          this.error(error as Error)
          return 'export {}'
        }
      },
    },
  ]
}
