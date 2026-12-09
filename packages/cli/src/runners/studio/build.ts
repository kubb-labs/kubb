import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs, getElapsedMs, read } from '@internals/utils'
import { cliReporter, type Diagnostic, Diagnostics, Hookable, type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { BranchBuildChanges, BuildChanges, PublishedBuild } from '@kubb/build'
import { pluralize } from '../../ui/text.ts'
import { createPlainWriter } from '../../loggers/plainWriter.ts'
import installReporters from '../../loggers/reporters.ts'
import { type CiContext, detectCi } from './ci.ts'
import { loadBuild } from './loadBuild.ts'
import { type BuildOptions, loadProjectConfigs, runStudio } from './run.ts'
import type { command } from '../../commands/studio/build.ts'
import type { CommandRunner } from 'gunshi'

/**
 * Walks up from `directory` to the first package.json with a name and a version.
 */
async function findPackageJson(directory: string): Promise<{ name: string; version: string }> {
  const packageJson = JSON.parse(await read(join(directory, 'package.json')).catch(() => '{}')) as Partial<{ name: string; version: string }>
  if (packageJson.name && packageJson.version) return { name: packageJson.name, version: packageJson.version }

  const parent = dirname(directory)
  if (parent === directory)
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `No package.json with a name and a version found above ${process.cwd()}`,
      help: 'Pass `--name` and `--package-version`, or run from a package with a package.json.',
    })

  return findPackageJson(parent)
}

function resolveCiIdentity(options: BuildOptions): CiContext {
  const detected = detectCi()
  // A custom --id drops the detected base, since runs on that branch may use a custom id too.
  const ci = options.id
    ? {
        id: options.id,
        name: detected?.name ?? options.id,
        commit: detected?.commit,
        repository: detected?.repository,
        pullRequestNumber: detected?.pullRequestNumber,
      }
    : detected

  if (!ci) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: 'Could not detect a supported CI provider (GitHub Actions, GitLab CI, Bitbucket Pipelines, CircleCI). Pass --id.',
    })
  }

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

/** The organization CI API key, from `KUBB_TOKEN`. */
function resolveToken(): string {
  const token = process.env.KUBB_TOKEN
  if (!token) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: 'An organization CI API key is required. Set KUBB_TOKEN.',
    })
  }
  return token
}

/** The package name and version: `--name` and `--package-version`, and package.json for whichever is missing. */
async function resolvePackage(options: BuildOptions): Promise<{ name: string; version: string }> {
  if (options.name && options.packageVersion) return { name: options.name, version: options.packageVersion }

  const found = await findPackageJson(process.cwd())
  return { name: options.name ?? found.name, version: options.packageVersion ?? found.version }
}

/**
 * Generates the project, packs it, and publishes it to Kubb Studio with `@kubb/build`, under the CI
 * runner the run's identity names. A `--json` run that fails at any step prints the failure as JSON.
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
    const token = resolveToken()
    const { configPath, configs } = await loadProjectConfigs(options)
    const ci = resolveCiIdentity(options)
    const pkg = await resolvePackage(options)
    const { createBuild } = await loadBuild({ roots: [dirname(resolve(configPath)), process.cwd()], onFetch: step })
    const published = await createBuild({
      studioUrl: options.studioUrl,
      apiKey: token,
      configs,
      hooks,
      id: ci.id,
      name: ci.name,
      packageName: pkg.name,
      version: pkg.version,
      commit: ci.commit,
      baseId: ci.base?.id,
      repository: ci.repository,
      pullRequestNumber: ci.pullRequestNumber,
    }).publish()
    const result = toResult({ studioUrl: options.studioUrl, build: published, ci })

    step(`✓ Packed ${result.name ?? pkg.name}@${result.version ?? pkg.version}`)
    step(`✓ Published build ${result.number ? `#${result.number}` : result.id} for ${ci.name}${ci.commit ? `@${ci.commit.slice(0, 7)}` : ''}`)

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
        name: values.name,
        packageVersion: values.packageVersion,
        json: values.json,
      }),
    { json: values.json },
  )
