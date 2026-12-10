import { spawn } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { getConfigFolder } from '@internals/shared'
import { formatMs, getElapsedMs, read, toError } from '@internals/utils'
import { cliReporter, type Diagnostic, Diagnostics, Hookable, type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { BranchBuildChanges, BuildChanges, BuildUploadMetadata, PublishedBuild, PushBuild } from '@kubb/build'
import { pluralize } from '../../ui/text.ts'
import { createPlainWriter } from '../../loggers/plainWriter.ts'
import installReporters from '../../loggers/reporters.ts'
import { type CiContext, detectCi } from './ci.ts'
import { loadBuild } from './loadBuild.ts'
import { type BuildOptions, loadProjectConfigs, runStudio } from './run.ts'
import type { command } from '../../commands/studio/build.ts'
import type { CommandRunner } from 'gunshi'

// Studio refuses a runner name longer than this.
const RUNNER_NAME_MAX_LENGTH = 100

/** The version in the nearest package.json at or above `directory`, `undefined` when it has none. */
async function readPackageJsonVersion(directory: string): Promise<string | undefined> {
  const file = join(directory, 'package.json')
  const text = await read(file).catch(() => undefined)
  if (text === undefined) {
    const parent = dirname(directory)
    return parent === directory ? undefined : readPackageJsonVersion(parent)
  }

  const { version } = parsePackageJson({ file, text })
  return typeof version === 'string' && version ? version : undefined
}

function parsePackageJson({ file, text }: { file: string; text: string }): { version?: unknown } {
  try {
    return JSON.parse(text) as { version?: unknown }
  } catch (error) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `${file} is not valid JSON`,
      help: 'Fix the package.json, or pass --package-version or --bump.',
      cause: toError(error),
    })
  }
}

/** The identity of a run outside CI: one per machine and config folder, so its builds compare with the previous one. */
function localIdentity(root: string): CiContext {
  const id = `local:${hash('sha256', `${hostname()}:${root}`).slice(0, 32)}`

  return { id, name: `${hostname()} (${basename(root)})`.slice(0, RUNNER_NAME_MAX_LENGTH) }
}

/**
 * The run's identity: `--id`, the detected CI, or this machine outside CI. `--id` keeps the detected commit and pull
 * request but drops the detected base, since runs on that branch may use a custom id too.
 */
function resolveIdentity({ options, detected, root }: { options: BuildOptions; detected: CiContext | null; root: string }): CiContext {
  const ci: CiContext = options.id ? { ...detected, id: options.id, name: detected?.name ?? options.id, base: undefined } : (detected ?? localIdentity(root))
  // An explicit --base-id may not name a branch, so it labels the comparison itself.
  const base = options.baseId ? { branch: options.baseId, id: options.baseId } : ci.base

  return { ...ci, base: base?.id === ci.id ? undefined : base }
}

function absoluteUrl(studioUrl: string, path: string): string {
  return new URL(path, `${studioUrl}/`).toString()
}

/** Studio's npm-style tarball path for one version, such as `/packages/@acme/api/-/api-1.2.0.tgz`. */
function versionPath({ name, version }: { name: string; version: string }): string {
  return `/packages/${name}/-/${name.split('/').at(-1)}-${version}.tgz`
}

type BuildResult = {
  id: string
  /** Sequence number on the CI runner, when Studio sends one. */
  number?: number
  name: string | null
  version: string | null
  integrity: string | null
  /** Installs the latest release, or this version on a preview, or this build by id when it has no name. */
  url: string
  /** Installs this version of the package. Absent on a build without a name or a version, and on one CI published itself. */
  versionUrl?: string
  /** Where CI published the build itself with --publish. Studio keeps no copy of it. */
  publishedUrl?: string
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
  const publishedUrl = build.publishedUrl ?? undefined

  return {
    id: build.id,
    number: build.number,
    name: build.name,
    version: build.version,
    integrity: build.integrity,
    url: publishedUrl ?? absoluteUrl(studioUrl, build.url),
    versionUrl: build.name && build.version && !publishedUrl ? absoluteUrl(studioUrl, versionPath({ name: build.name, version: build.version })) : undefined,
    publishedUrl,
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
      ...(result.publishedUrl
        ? [row('Where', result.publishedUrl)]
        : [
            row('Use', `npm i ${result.versionUrl ?? result.url}`),
            ...(result.versionUrl && result.versionUrl !== result.url ? [row('Latest', `npm i ${result.url}`)] : []),
          ]),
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

/** The CI token in `KUBB_TOKEN`, which names the project the build goes to. */
function resolveToken(): string {
  const token = process.env.KUBB_TOKEN
  if (token) return token

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidArgument,
    severity: 'error',
    message: 'A CI token for the project is required. Set KUBB_TOKEN.',
    help: 'Create a token for the project in Kubb Studio, under Settings › Integrations › CI, and set it as KUBB_TOKEN.',
  })
}

/** The version Studio should take: `--package-version`, then `--bump`, then package.json. Without any, Studio picks the next one. */
async function resolveVersion({
  options,
  root,
}: {
  options: BuildOptions
  root: string
}): Promise<Pick<BuildUploadMetadata, 'version' | 'bump' | 'packageJsonVersion'>> {
  if (options.packageVersion) return { version: options.packageVersion }
  if (options.bump) return { bump: options.bump }

  const packageJsonVersion = await readPackageJsonVersion(root)
  return packageJsonVersion ? { packageJsonVersion } : {}
}

// The schemes Studio records, so a URL it would refuse fails before anything is published.
const PUBLISHED_URL = /^(?:https?|s3|gs):\/\/\S+$/

/**
 * `--publish` and `--published-url` go together: Studio needs to know where the command put the build. The URL is
 * checked here, before the command publishes anything.
 */
function resolvePublish(options: BuildOptions): { command: string; url: string } | undefined {
  if (!options.publish && !options.publishedUrl) return undefined
  if (!options.publish || !options.publishedUrl) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: options.publish ? '--publish needs --published-url' : '--published-url needs --publish',
      help: "Pass both: the command that publishes the build, and where it puts it, such as --published-url 'https://www.npmjs.com/package/{name}/v/{version}'.",
    })
  }
  if (!PUBLISHED_URL.test(options.publishedUrl)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `--published-url must be an https://, http://, s3:// or gs:// URL, not ${options.publishedUrl}`,
      help: 'Pass where the command puts the build, such as s3://acme-builds/{version}.tgz.',
    })
  }

  return { command: options.publish, url: options.publishedUrl }
}

/**
 * Publishes a reserved package with the `--publish` command. The package goes to a temporary folder, and the command runs
 * in a shell with its path, name, version and integrity in `KUBB_TARBALL`, `KUBB_PACKAGE_NAME`, `KUBB_PACKAGE_VERSION`
 * and `KUBB_INTEGRITY`. The values go through the environment, never into the command text. The command's output goes
 * to stderr with `--json`, so stdout keeps the one JSON line.
 */
function createPush({ command, url, json }: { command: string; url: string; json?: boolean }): PushBuild {
  return async ({ tarball, name, version, integrity }, { signal }) => {
    const folder = await mkdtemp(join(tmpdir(), 'kubb-build-'))
    try {
      const file = join(folder, `${name.split('/').at(-1)}-${version}.tgz`)
      await writeFile(file, tarball)
      // The command is the caller's own, like an npm script, so it runs in a shell.
      const child = spawn(command, {
        shell: true,
        stdio: ['ignore', json ? 2 : 'inherit', 'inherit'],
        signal,
        env: { ...process.env, KUBB_TARBALL: file, KUBB_PACKAGE_NAME: name, KUBB_PACKAGE_VERSION: version, KUBB_INTEGRITY: integrity },
      })
      const [code, killedBy] = await new Promise<[number | null, NodeJS.Signals | null]>((done, fail) => {
        child.once('error', fail)
        child.once('close', (exitCode, exitSignal) => done([exitCode, exitSignal]))
      })
      if (code !== 0) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.studioBuildFailed,
          severity: 'error',
          message: `The --publish command failed${killedBy ? `, stopped by ${killedBy}` : ` with exit code ${code}`}`,
          help: 'Check the command and the credentials it uses. Studio frees the reserved version after 15 minutes.',
        })
      }

      return { url: url.replaceAll('{name}', name).replaceAll('{version}', version) }
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }
}

/**
 * Publishes to Studio, or with the `--publish` command through `publishWith`. A project's `@kubb/build` older than the
 * CLI has no `publishWith`, so that fails with an update hint.
 */
function publishBuild({
  build,
  publish,
  json,
}: {
  build: { publish(): Promise<PublishedBuild>; publishWith?(push: PushBuild): Promise<PublishedBuild> }
  publish: { command: string; url: string } | undefined
  json?: boolean
}): Promise<PublishedBuild> {
  if (!publish) return build.publish()
  if (typeof build.publishWith !== 'function') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioBuildFailed,
      severity: 'error',
      message: 'The installed @kubb/build cannot publish a build itself',
      help: 'Update @kubb/build to the version of the Kubb CLI.',
    })
  }

  return build.publishWith(createPush({ ...publish, json }))
}

/** The summary's first line: the build's number and runner, and where CI published it when it did so itself. */
function publishedLine({ result, runner, commit }: { result: BuildResult; runner: string; commit?: string }): string {
  const build = `build ${result.number ? `#${result.number}` : result.id} for ${runner}${commit ? `@${commit.slice(0, 7)}` : ''}`

  return result.publishedUrl ? `✓ Published ${result.publishedUrl} and recorded ${build}` : `✓ Published ${build}`
}

/**
 * Generates the project, packs it, and publishes it to Kubb Studio with `@kubb/build`, in CI or locally, with a CI token.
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
    const apiKey = resolveToken()
    const { configPath, configs } = await loadProjectConfigs(options)
    // The config's project folder, so the identity and the version do not depend on where the command runs.
    const root = getConfigFolder(resolve(configPath))
    const ci = resolveIdentity({ options, detected: detectCi(), root })
    const version = await resolveVersion({ options, root })
    const publish = resolvePublish(options)
    const { createBuild } = await loadBuild({ roots: [root, process.cwd()] })
    const created = createBuild({
      studioUrl: options.studioUrl,
      apiKey,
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
    const published = await publishBuild({ build: created, publish, json: options.json })
    const result = toResult({ studioUrl: options.studioUrl, build: published, ci })

    step(`✓ Packed ${[result.name, result.version].filter(Boolean).join('@') || 'the build'}`)
    step(publishedLine({ result, runner: published.runner.name, commit: ci.commit }))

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
        publish: values.publish,
        publishedUrl: values.publishedUrl,
        json: values.json,
      }),
    { json: values.json },
  )
