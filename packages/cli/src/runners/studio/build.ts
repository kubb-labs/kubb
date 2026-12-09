import { hash } from 'node:crypto'
import { hostname } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs, getElapsedMs, read } from '@internals/utils'
import { cliReporter, type Diagnostic, Diagnostics, Hookable, type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { BuildAuth, BranchBuildChanges, BuildChanges, BuildUploadMetadata, PublishedBuild } from '@kubb/build'
import { pluralize } from '../../ui/text.ts'
import { createPlainWriter } from '../../loggers/plainWriter.ts'
import installReporters from '../../loggers/reporters.ts'
import { type CiContext, detectCi } from './ci.ts'
import { getProjectRoot, readCredentials } from './credentials.ts'
import { loadBuild } from './loadBuild.ts'
import { type BuildOptions, loadProjectConfigs, runStudio } from './run.ts'
import type { command } from '../../commands/studio/build.ts'
import type { CommandRunner } from 'gunshi'

/** The version in the nearest package.json at or above `directory`, `undefined` when it has none. */
async function readPackageJsonVersion(directory: string): Promise<string | undefined> {
  const text = await read(join(directory, 'package.json')).catch(() => undefined)
  if (text !== undefined) {
    const { version } = JSON.parse(text) as { version?: unknown }
    return typeof version === 'string' && version ? version : undefined
  }
  const parent = dirname(directory)
  return parent === directory ? undefined : readPackageJsonVersion(parent)
}

/** The identity of a run outside CI: one per machine and project, so its builds compare with the previous one. */
function localIdentity(): CiContext {
  const root = getProjectRoot()
  const id = `local:${hash('sha256', `${hostname()}:${root}`).slice(0, 32)}`

  return { id, name: `${hostname()} (${basename(root)})`.slice(0, 100) }
}

/** The run's identity: the detected CI, `--id`, or this machine outside CI. */
function resolveIdentity(options: BuildOptions, detected: CiContext | null): CiContext {
  // A custom --id drops the detected base, since runs on that branch may use a custom id too.
  const ci: CiContext = options.id
    ? {
        id: options.id,
        name: detected?.name ?? options.id,
        commit: detected?.commit,
        repository: detected?.repository,
        pullRequestNumber: detected?.pullRequestNumber,
      }
    : (detected ?? localIdentity())

  // An explicit --base-id may not name a branch, so it labels the comparison itself.
  const base = options.baseId ? { branch: options.baseId, id: options.baseId } : ci.base

  return { ...ci, base: base?.id === ci.id ? undefined : base }
}

function absoluteUrl(studioUrl: string, path: string): string {
  return new URL(path, `${studioUrl}/`).toString()
}

type BuildResult = {
  id: string
  /** Sequence number on the CI runner, when Studio sends one. */
  number?: number
  name: string | null
  version: string | null
  integrity: string | null
  url: string
  buildIdUrl: string
  /** Studio page of the build, when Studio sends one. */
  webUrl?: string
  expiresAt: string
  runnerUrl: string
  /** What changed since the previous build of this package on this runner. */
  changes?: BuildChanges
  /** What differs from the latest build of the base branch, named by `branch`. */
  branchChanges?: BranchBuildChanges & { branch: string }
}

function toResult({ studioUrl, build, ci }: { studioUrl: string; build: PublishedBuild; ci: CiContext }): BuildResult {
  return {
    id: build.id,
    number: build.number,
    name: build.name,
    version: build.version,
    integrity: build.integrity,
    url: absoluteUrl(studioUrl, build.url),
    buildIdUrl: absoluteUrl(studioUrl, build.buildIdUrl),
    webUrl: build.webUrl ? absoluteUrl(studioUrl, build.webUrl) : undefined,
    expiresAt: build.expiresAt,
    runnerUrl: absoluteUrl(studioUrl, `/runners/${build.runner.slug ?? build.runner.id}`),
    changes: build.changes,
    branchChanges: build.branchChanges && ci.base ? { ...build.branchChanges, branch: ci.base.branch } : undefined,
  }
}

/** How many files differ, `against` what, in the words and colors `kubb generate` uses: `2 added · 1 modified`. */
function describeChanges(changes: BuildChanges, against: string): string {
  const { added, modified, deleted } = changes
  const parts = [
    added.length && styleText('green', `${added.length} added`),
    modified.length && styleText('yellow', `${modified.length} modified`),
    deleted.length && styleText('red', `${deleted.length} deleted`),
  ].filter(Boolean)

  return parts.length ? `${parts.join(styleText('dim', ' · '))}  ${against}` : `No changes ${against}`
}

/** One summary line: how many files changed, and since which run. */
export function formatChanges(changes: BuildChanges): string {
  if (!changes.base) {
    return 'First build'
  }
  const { number, commit, createdAt } = changes.base

  return describeChanges(changes, `vs ${number ? `#${number}` : (commit?.slice(0, 7) ?? createdAt)}`)
}

/** One summary line: how the build differs from the base branch's latest one. */
export function formatBranchChanges(changes: BranchBuildChanges & { branch: string }): string {
  if (changes.base) return describeChanges(changes, `vs ${changes.branch}`)

  return changes.baseFound ? `No build of ${changes.branch} for this package yet` : `No build of ${changes.branch} to compare with`
}

function printSummary(result: BuildResult): void {
  const row = (label: string, value: string) => `  ${styleText('dim', label.padEnd(7))} ${value}`

  console.log(
    [
      '',
      ...(result.webUrl ? [row('View', styleText('cyan', result.webUrl))] : []),
      ...(result.changes ? [row('Diff', formatChanges(result.changes))] : []),
      ...(result.branchChanges ? [row('Branch', formatBranchChanges(result.branchChanges))] : []),
      row('Use', `npm i ${result.url}`),
      row('Expires', result.expiresAt.slice(0, 10)),
    ].join('\n'),
  )
}

const isSameProblem = (a: Diagnostic, b: Diagnostic) => a.code === b.code && a.message === b.message

/**
 * The problems a run reports, so a failed `--json` run can print them for the pipeline that called it: coded ones from
 * `kubb:diagnostic`, and uncoded ones from `kubb:error` with their own stack.
 */
class BuildProblems {
  readonly #problems: Array<Diagnostic> = []

  constructor(hooks: Hookable<KubbHooks>) {
    hooks.hook('kubb:diagnostic', ({ diagnostic }) => {
      if (Diagnostics.isProblem(diagnostic)) this.#add(diagnostic)
    })
    hooks.hook('kubb:error', ({ error }) => this.#add(Diagnostics.from(error)))
  }

  /**
   * The one JSON line a failed `--json` run prints: every problem the run reported, then each error it stopped on that
   * is not one of them. An uncoded error is left out when the run reported an error already, since it only restates
   * them, as `Generation failed: 1 error: …` does.
   */
  failureJson(error: unknown): string {
    const reported = this.#problems.some((problem) => problem.severity === 'error')
    const thrown = (error instanceof AggregateError ? error.errors : [error]).map((cause) => Diagnostics.from(cause))
    const stoppedOn = thrown.filter(
      (diagnostic) => !this.#problems.some((problem) => isSameProblem(problem, diagnostic)) && !(reported && diagnostic.code === Diagnostics.code.unknown),
    )
    const diagnostics = [...this.#problems, ...stoppedOn]

    return JSON.stringify({ status: 'failed', diagnostics: diagnostics.map((diagnostic) => Diagnostics.serialize(diagnostic)) })
  }

  #add(diagnostic: Diagnostic): void {
    if (!this.#problems.some((problem) => isSameProblem(problem, diagnostic))) this.#problems.push(diagnostic)
  }
}

function createBuildProblems(hooks: Hookable<KubbHooks>): BuildProblems {
  return new BuildProblems(hooks)
}

/**
 * How the build signs in: the CI key in `KUBB_TOKEN`, else outside CI the token of the runner this project paired as
 * with `kubb studio`, when it paired with the same Studio.
 */
async function resolveAuth({ studioUrl, inCi }: { studioUrl: string; inCi: boolean }): Promise<BuildAuth> {
  const apiKey = process.env.KUBB_TOKEN
  if (apiKey) return { apiKey }

  const credentials = inCi ? null : await readCredentials()
  if (credentials?.studioUrl === studioUrl) return { runnerToken: credentials.token }

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidArgument,
    severity: 'error',
    message: inCi ? 'A CI token is required. Set KUBB_TOKEN.' : 'This project is not paired with Kubb Studio, and KUBB_TOKEN is not set.',
    help: inCi
      ? 'Create a token for the project in Kubb Studio, under Settings, Integrations, CI.'
      : 'Run `kubb studio` in this project to pair it, or set KUBB_TOKEN to a CI token.',
  })
}

/** The version Studio should take: `--package-version`, then `--bump`, then package.json. Without any, Studio picks the next one. */
async function resolveVersion(options: BuildOptions): Promise<Pick<BuildUploadMetadata, 'version' | 'bump' | 'packageJsonVersion'>> {
  if (options.packageVersion) return { version: options.packageVersion }
  if (options.bump) return { bump: options.bump }

  const packageJsonVersion = await readPackageJsonVersion(process.cwd())
  return packageJsonVersion ? { packageJsonVersion } : {}
}

/**
 * Generates the project, packs it, and publishes it to Kubb Studio with `@kubb/build`, in CI or on a paired machine.
 * Studio names the package after the project and works out the version. A `--json` run that fails prints the failure as JSON.
 */
export async function build(options: BuildOptions): Promise<void> {
  const logLevel = logLevelMap[options.logLevel ?? 'info']
  const write = options.json ? (line: string) => console.error(line) : (line: string) => console.log(line)
  const hooks = new Hookable<KubbHooks>()
  // The steps below are the CI log. The run's summary and warnings show with --log-level verbose, its errors always.
  installReporters({
    hooks,
    logLevel: logLevel > logLevelMap.info ? logLevel : logLevelMap.silent,
    reporters: [cliReporter],
    writer: createPlainWriter(write),
  })
  const step = (message: string) => {
    if (logLevel > logLevelMap.silent) write(message)
  }
  const problems = createBuildProblems(hooks)

  hooks.hook('kubb:generation:end', ({ filesCreated = 0, status, hrStart }) => {
    if (status !== 'failed' && hrStart) step(`✓ Generated ${pluralize(filesCreated, 'file')} in ${formatMs(getElapsedMs(hrStart))}`)
  })

  try {
    const detected = detectCi()
    const auth = await resolveAuth({ studioUrl: options.studioUrl, inCi: Boolean(detected) })
    const { configPath, configs } = await loadProjectConfigs(options)
    const ci = resolveIdentity(options, detected)
    const version = await resolveVersion(options)
    const { build: publish } = await loadBuild({ roots: [dirname(resolve(configPath)), process.cwd()], onFetch: step })
    const published = await publish({
      studioUrl: options.studioUrl,
      ...auth,
      configs,
      hooks,
      id: ci.id,
      name: ci.name,
      ...version,
      commit: ci.commit,
      baseId: ci.base?.id,
      repository: ci.repository,
      pullRequestNumber: ci.pullRequestNumber,
    })
    const result = toResult({ studioUrl: options.studioUrl, build: published, ci })

    step(`✓ Packed ${[result.name, result.version].filter(Boolean).join('@') || 'the build'}`)
    step(`✓ Published build ${result.number ? `#${result.number}` : result.id} for ${published.runner.name}${ci.commit ? `@${ci.commit.slice(0, 7)}` : ''}`)

    if (options.json) console.log(JSON.stringify(result))
    else printSummary(result)
  } catch (error) {
    step('✖ Build failed')
    if (options.json) console.log(problems.failureJson(error))
    throw error
  }
}

export const runner: CommandRunner<{ args: typeof command.args; extensions: {} }> = ({ values }) =>
  runStudio(
    values,
    (options) =>
      build({
        ...options,
        id: values.id,
        baseId: values.baseId,
        bump: values.bump,
        packageVersion: values.packageVersion,
        json: values.json,
      }),
    { json: values.json },
  )
