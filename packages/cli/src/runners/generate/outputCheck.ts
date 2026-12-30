import { join, relative, resolve } from 'node:path'
import { configProblem, INVALID_CONFIG_HELP, listFiles, read, toPosixPath } from '@internals/utils'
import { type Config, createLockfile, Diagnostics, hasOutputPasses } from '@kubb/core'
import { type FileChange, fingerprintFile, forEachChangedFile, type GenerationResult, outputReader } from '@internals/shared'

export type Origin = { config: Config; root: string }

// Core copies a symbol key when it resolves the config, so the origin survives.
const originKey = Symbol('kubb.check.origin')
type CheckConfig = Config & { [originKey]?: Origin }
const originOf = (config: Config): Origin => (config as CheckConfig)[originKey]!

/** A change as a check reports it, with `path` relative to the config root in POSIX form. */
function toStaleFile({ change, root }: { change: FileChange; root: string }): FileChange {
  return { ...change, path: toPosixPath(relative(root, change.path)) }
}

/**
 * Adds the files `output.clean` would delete to `stale`: on disk under `output.path`, but not generated.
 * Only these are read, one at a time, for their line count.
 *
 * Paths are compared in POSIX form: on Windows some plugins record a path with `/` and others with `\`.
 */
export async function addDeletedFiles({
  origin,
  generated,
  stale,
}: {
  origin: Origin
  generated: ReadonlySet<string>
  stale: Array<FileChange>
}): Promise<void> {
  const outputPath = resolve(origin.root, origin.config.output.path)
  const generatedPaths = new Set([...generated].map(toPosixPath))
  for await (const name of listFiles(outputPath)) {
    const filePath = join(outputPath, name)
    if (generatedPaths.has(toPosixPath(filePath))) continue
    const source = await read(filePath).catch(() => null)
    if (source === null) continue
    const change: FileChange = { path: filePath, status: 'deleted', additions: 0, deletions: fingerprintFile(source).deletedLines }
    stale.push(toStaleFile({ change, root: origin.root }))
  }
}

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
export class OutputCheck {
  readonly #lockfile: boolean
  #changed = false
  #missingLockfile = false

  constructor({ lockfile = true }: OutputCheckOptions = {}) {
    this.#lockfile = lockfile
  }

  get changed(): boolean {
    return this.#changed
  }

  /**
   * `true` once a config that formats or lints its output has no `kubb-lock.json` to compare with.
   */
  get missingLockfile(): boolean {
    return this.#missingLockfile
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
  }): Promise<NonNullable<GenerationResult['check']> & { unchanged: number; fromLockfile: number }> {
    const origin = originOf(config)
    const lockfile = this.#lockfile ? await createLockfile({ root: origin.root }) : undefined
    const noLockfile = !lockfile?.exists && hasOutputPasses(origin.config)
    this.#missingLockfile ||= noLockfile
    const stale: Array<FileChange> = []

    // One pass: each file is read from both sides, compared and dropped, so only the stale ones stay in memory.
    const { unchanged, fromLockfile } = await forEachChangedFile({
      paths,
      readAfter: outputReader(texts),
      readBefore: (filePath) => read(filePath).catch(() => null),
      lockfile,
      onChange: ({ change }) => {
        stale.push(toStaleFile({ change, root: origin.root }))
      },
    })
    if (origin.config.output.clean) await addDeletedFiles({ origin, generated: paths, stale })

    stale.sort((a, b) => a.path.localeCompare(b.path))
    this.#changed ||= stale.length > 0

    const lockfileState = noLockfile ? (this.#lockfile ? 'missing' : 'disabled') : undefined

    return { changed: stale.length > 0, files: stale, unchanged, fromLockfile, ...(lockfileState && { lockfile: lockfileState }) }
  }
}

export function createOutputCheck(options: OutputCheckOptions = {}): OutputCheck {
  return new OutputCheck(options)
}
