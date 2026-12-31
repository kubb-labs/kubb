import path from 'node:path'
import { createKubb, type Diagnostic, Diagnostics, eventName, type KubbEvent, type ProblemDiagnostic, type UserConfig } from '@kubb/core'
import { findConfigFile, loadConfigFile, logLevel, printSummary, toGenerationResult } from '@kubb/core/internal'
import { applyDefaults } from './apply-defaults.ts'
import type { UnpluginFactory } from 'unplugin'
import { generateModule, hasInput, resolveInput, selectConfig, toRealPath } from './generate-module.ts'
import { stripTypes } from './strip-types.ts'

export type UnpluginKubbOptions = {
  /**
   * Kubb config passed to the unplugin entry point. When not set, the plugin loads
   * `kubb.config.*` the way the Kubb CLI finds it, from the current working directory up.
   */
  config?: UserConfig | undefined
  /**
   * Folder the lookup of `kubb.config.*` starts from, when `config` is not set.
   *
   * @default process.cwd()
   */
  cwd?: string | undefined
}

/** Spec files an import loads as a module, the extensions `openapi-import` registers too. A config's `input` file loads whatever its name. */
const specFilePattern = /\.openapi\.ya?ml$/

/** Ends the virtual id of a JSON spec module under Vite, so its JSON plugin skips it. */
const jsonModuleSuffix = '.kubb.js'

/** The spec file behind a module id, without the virtual prefix and suffix that a JSON spec gets under Vite. */
const toSpecFile = (id: string) => (id.startsWith('\0') && id.endsWith(jsonModuleSuffix) ? id.slice(1, -jsonModuleSuffix.length) : id)

const name = 'unplugin-kubb'

async function report(events: AsyncIterable<KubbEvent>): Promise<void> {
  for await (const event of events) {
    const result = toGenerationResult(event)
    if (result) printSummary(result, { logLevel: logLevel.info })
    // The summary only lists a generation's diagnostics, so a warning raised outside one, such as schemas the configs define differently, prints here.
    if (event.type === eventName.message && event.data.level === 'warn') console.warn(`[${name}] ${event.data.message}`)
  }
}

// A failure to print must not fail the host build.
async function reportEvents(events: AsyncIterable<KubbEvent>): Promise<void> {
  try {
    await report(events)
  } catch (error) {
    console.error(error)
  }
}

// Callers throw this: webpack, Rspack, esbuild, and Farm contexts have no `this.error`. It keeps the
// problem's code, help and location, so the bundler shows the same diagnostic.
const toError = (problem: ProblemDiagnostic | undefined, message: string) =>
  new Diagnostics.Error({ ...(problem ?? { code: Diagnostics.code.unknown, severity: 'error' }), message: `[${name}] ${message}` })

/** The config passed as `config`, else the configs of the `kubb.config.*` found from `cwd` up. */
async function loadConfigs(options: UnpluginKubbOptions | undefined): Promise<Array<UserConfig>> {
  if (options?.config) return [options.config]

  const file = findConfigFile(options?.cwd)
  if (!file) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequired,
      severity: 'error',
      message: `[${name}] Config is not set`,
      help: 'Pass your Kubb config as the `config` option of the plugin, or add a `kubb.config.ts`.',
      location: { kind: 'config' },
    })
  }
  return loadConfigFile<UserConfig>({ file, cli: {} })
}

/**
 * Runs the generation once for each config with an `input`, and prints the summary of each.
 * @throws {Diagnostics.Error} When a generation fails.
 */
async function generate(userConfigs: Array<UserConfig>): Promise<void> {
  const configs = userConfigs.filter(hasInput).map(applyDefaults)
  // Every config generates, so a failing one does not hide the others' output or errors. The first failure fails the host build.
  let failed: Array<Diagnostic> | undefined
  const kubb = createKubb(configs)
  const reported = reportEvents(kubb.events)
  for await (const { success, diagnostics } of kubb.generate()) {
    if (!success) failed ??= diagnostics
  }
  await reported
  if (!failed) return

  const failedCount = Diagnostics.failedPlugins(failed).length
  const firstError = Diagnostics.errors(failed)[0]
  throw toError(
    firstError,
    failedCount > 0 ? `Generation failed: ${failedCount} failed plugin${failedCount === 1 ? '' : 's'}` : (firstError?.message ?? 'Generation failed'),
  )
}

/**
 * Runs the generation of `config`, or of the `kubb.config.*` found from `cwd`, outside a bundler.
 * For a host that generates in its own hook, such as the Nuxt module before its builds start.
 * @throws {Diagnostics.Error} When no config is found, or a generation fails.
 */
export async function generateOnce(options: UnpluginKubbOptions | undefined): Promise<void> {
  await generate(await loadConfigs(options))
}

/**
 * Builds the Kubb unplugin for every unplugin bundler. `unplugin-kubb` runs the generation once for
 * each config with an `input` (only during `build` under Vite), and `unplugin-kubb:import` loads an
 * imported config `input` file, or a {@link specFilePattern} file, as one module. Without `config`, it loads `kubb.config.*`.
 */
export const unpluginFactory: UnpluginFactory<UnpluginKubbOptions | undefined, true> = (options, meta) => {
  // Loaded once per instance, like the generation below: restart the build after editing the config file.
  // A failed load is not kept, so the next build or import tries again.
  let loaded: Promise<Array<UserConfig>> | undefined
  async function loadConfigsOrReset(): Promise<Array<UserConfig>> {
    try {
      return await loadConfigs(options)
    } catch (error) {
      loaded = undefined
      throw error
    }
  }
  const loadConfigsOnce = () => (loaded ??= loadConfigsOrReset())

  const runGeneration = async () => generate(await loadConfigsOnce())

  // The `input` files of every config, so an import of one loads as a spec module whatever its name.
  let inputs = new Set<string>()

  // A rerun with `output.clean` loops webpack and Rspack watchers, so generate once per instance.
  let generation: Promise<void> | undefined

  // A failed generation is not kept, so the next `buildStart` tries again.
  async function runGenerationOnce(): Promise<void> {
    try {
      await runGeneration()
    } catch (error) {
      generation = undefined
      throw error
    }
  }

  return [
    {
      name,
      enforce: 'pre',
      apply: meta.framework === 'vite' ? 'build' : undefined,
      async buildStart() {
        generation ??= runGenerationOnce()
        await generation
      },
    },
    {
      name: `${name}:import`,
      enforce: 'pre',
      // `loadInclude` cannot wait, so the configs are read here first. A missing config fails the import that needs it, not the start.
      async buildStart() {
        const configs = await loadConfigsOnce().catch(() => [])
        inputs = new Set(configs.map((config) => resolveInput(config, process.cwd())).filter((input) => input !== undefined))
      },
      // Vite 7 and older run their JSON plugin on every `.json` id and ignore `moduleType`, so a JSON input gets a virtual id.
      vite: {
        async resolveId(source, importer) {
          if (!source.endsWith('.json')) return null
          const resolved = await this.resolve(source, importer, { skipSelf: true })
          return resolved && inputs.has(toRealPath(resolved.id)) ? `\0${resolved.id}${jsonModuleSuffix}` : null
        },
      },
      loadInclude: (moduleId) => {
        const id = toSpecFile(moduleId)
        return inputs.has(toRealPath(id)) || specFilePattern.test(id)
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
          const { text, errors, sources } = await generateModule({ root: path.dirname(id), input: id, config })
          // A spec can `$ref` other files, so a change to one reloads the module in watch mode.
          for (const source of sources) this.addWatchFile(source)
          if (errors[0]) throw toError(errors[0], `${id}: ${errors[0].message}`)

          // Bundlers do not strip types from a `.yaml` module, so hand them JavaScript.
          // `moduleType` keeps Rolldown and Vite from parsing a `.json` spec module as JSON.
          return { code: stripTypes(text, `${id}.ts`), moduleType: 'js' }
        } catch (error) {
          // unplugin's webpack and Rspack loader never settles when `load` throws, so report the error instead.
          if (meta.framework !== 'webpack' && meta.framework !== 'rspack') throw error
          this.error(error instanceof Error ? error : new Error(String(error)))
          return 'export {}'
        }
      },
    },
  ]
}

/**
 * The Kubb unplugin without the generation: only `unplugin-kubb:import`, which loads imported specs.
 * Use it where the generation must not run: a dev server, or a build that follows one that already
 * generated, such as Nuxt's server build after its client build.
 */
export const importUnpluginFactory: UnpluginFactory<UnpluginKubbOptions | undefined, true> = (options, meta) => {
  return unpluginFactory(options, meta).filter((plugin) => plugin.name === `${name}:import`)
}
