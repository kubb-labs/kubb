import { resolve } from 'node:path'
import { configProblem, INVALID_CONFIG_HELP } from '@internals/utils'
import { type Config, createLockfile, Diagnostics, hasOutputPasses } from '@kubb/core'
import { diffWithDisk } from '@internals/shared'
import type { ComparedOutput, OutputComparer } from '@internals/shared/cli'

type Origin = { config: Config; root: string }

// Core copies a symbol key when it resolves the config, so the origin survives.
const originKey = Symbol('kubb.check.origin')
type CheckConfig = Config & { [originKey]?: Origin }
const originOf = (config: Config): Origin => (config as CheckConfig)[originKey]!

export type OutputCheckOptions = {
  /** Set to `false` to compare without `kubb-lock.json`, so only a file holding the generated text is up to date. */
  lockfile?: boolean
}

/**
 * One `kubb generate --check` run. Each config generates without writing and no formatter or linter runs.
 *
 * A generated file is up to date when the file on disk holds the same text, or when `kubb-lock.json`
 * records that this exact source came out of the output passes as the text on disk. `kubb generate`
 * writes that record, so the check gives the same answer on a fresh checkout.
 */
export class OutputCheck implements OutputComparer {
  readonly #lockfile: boolean
  #changed = false

  constructor({ lockfile = true }: OutputCheckOptions = {}) {
    this.#lockfile = lockfile
  }

  get changed(): boolean {
    return this.#changed
  }

  /**
   * The configs to generate instead: each writes nothing. Throws for a config a check cannot compare.
   */
  prepare(configs: ReadonlyArray<Config>): Array<Config> {
    return configs.map((config): CheckConfig => {
      if (config.output.write === false) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.invalidArgument,
          severity: 'error',
          message: '--check compares files on disk, but this config sets `output.write` to `false`.',
          help: 'Run --check on a config that writes its output.',
        })
      }

      // The overrides below hide `output.format` and `output.lint`, so check them first.
      const problem = configProblem(config.output)
      if (problem) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.invalidConfig,
          severity: 'error',
          message: problem,
          help: INVALID_CONFIG_HELP,
          location: { kind: 'config' },
        })
      }

      return {
        ...config,
        [originKey]: { config, root: resolve(config.root ?? '') },
        // Nothing is on disk for the passes to run over. The lockfile stands in for them.
        output: { ...config.output, write: false, format: false, lint: false, postGenerate: [] },
      }
    })
  }

  /**
   * The config as the user wrote it, for a config from `prepare`.
   */
  original(config: Config): Config {
    return originOf(config).config
  }

  async compare({
    config,
    texts,
    paths,
  }: {
    config: Config
    /** The printed text of each generated file by its path. */
    texts?: ReadonlyMap<string, string>
    paths: ReadonlySet<string>
  }): Promise<ComparedOutput> {
    const { config: original, root } = originOf(config)
    const lockfile = this.#lockfile ? await createLockfile({ root }) : undefined
    const changes = await diffWithDisk({
      root,
      cleanDir: original.output.clean ? resolve(root, original.output.path) : undefined,
      paths,
      readGenerated: (path) => texts?.get(path) ?? null,
      lockfile,
    })
    this.#changed ||= changes.files.length > 0
    if (lockfile?.exists || !hasOutputPasses(original)) return { ...changes, check: {} }

    return { ...changes, check: { lockfile: this.#lockfile ? 'missing' : 'disabled' } }
  }
}

export function createOutputCheck(options: OutputCheckOptions = {}): OutputCheck {
  return new OutputCheck(options)
}
