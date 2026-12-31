import { hash } from 'node:crypto'
import { hostname } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import {
  type BranchBuildChanges,
  type BuildChanges,
  type BuildUploadMetadata,
  getConfigFolder,
  logLevel as logLevelMap,
  type PublishedBuild,
} from '@kubb/core/internal'
import { createPlainWriter, installSummary } from '@kubb/core/internal/terminal'
import { formatMs, isRecord, pluralize, read, toError } from '@internals/utils'
import { createRun, type Diagnostic, Diagnostics, eventName, getEventSource } from '@kubb/core'
import { version as kubbVersion } from '../../../../package.json'
import { type CiContext, detectCi } from './ci.ts'
import { loadBuild } from '../../../builds/load-build.ts'
import { loadProjectConfigs, runStudio, type StudioOptions } from '../../run-studio.ts'
import type { command } from './build.ts'
import type { CommandRunner } from 'gunshi'

export type BuildOptions = Pick<StudioOptions, 'configPath' | 'studioUrl' | 'logLevel'> & {
  /**
   * Stable identity for the CI runner. Falls back to CI auto-detection.
   */
  id?: string | undefined
  /** Identity of another CI runner to also compare with. Falls back to CI auto-detection. */
  baseId?: string | undefined
  /** An exact version for the build. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release. */
  packageVersion?: string | undefined
  /** How to raise the project's last release when no `packageVersion` is given. A date project refuses it. */
  bump?: 'patch' | 'minor' | 'major' | undefined
  /**
   * Print the result as one JSON object instead of a summary.
   */
  json?: boolean | undefined
}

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
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : {}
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
function resolveIdentity({ options, detected, root }: { options: BuildOptions; detected: CiContext | undefined; root: string }): CiContext {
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
  /** Installs this version of the package. Absent on a build without a name or a version. */
  versionUrl?: string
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

/** The links and changes Studio sends for some builds only. */
function optionalResult({ studioUrl, published, ci }: { studioUrl: string; published: PublishedBuild; ci: CiContext }): Partial<BuildResult> {
  const { name, version, webUrl, changes, branchChanges } = published

  return {
    ...(name && version && { versionUrl: absoluteUrl(studioUrl, versionPath({ name, version })) }),
    ...(webUrl && { webUrl: absoluteUrl(studioUrl, webUrl) }),
    ...(changes && { changes }),
    ...(branchChanges && ci.base && { branchChanges: { ...branchChanges, branch: ci.base.branch } }),
  }
}

function toResult({ studioUrl, published, ci }: { studioUrl: string; published: PublishedBuild; ci: CiContext }): BuildResult {
  const { name, version, number } = published

  return {
    id: published.id,
    ...(number !== undefined && { number }),
    // Always printed by `--json`, so a name Studio left out reads `null` like one it sent as `null`.
    name: name ?? null,
    version: version ?? null,
    integrity: published.integrity ?? null,
    url: absoluteUrl(studioUrl, published.url),
    buildIdUrl: absoluteUrl(studioUrl, published.buildIdUrl),
    expiresAt: published.expiresAt,
    runnerUrl: absoluteUrl(studioUrl, `/runners/${published.runner.slug ?? published.runner.id}`),
    ...optionalResult({ studioUrl, published, ci }),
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

function row(label: string, value: string): string {
  return `  ${styleText('dim', label.padEnd(7))} ${value}`
}

function printSummary({ result, kept }: { result: BuildResult; kept: boolean | undefined }): void {
  console.log(
    [
      '',
      ...(result.webUrl ? [row('View', styleText('cyan', result.webUrl))] : []),
      ...(result.changes ? [row('Diff', formatChanges(result.changes))] : []),
      ...(result.branchChanges ? [row('Branch', formatBranchChanges(result.branchChanges))] : []),
      row('Use', `npm i ${result.versionUrl ?? result.url}`),
      ...(result.versionUrl && result.versionUrl !== result.url ? [row('Latest', `npm i ${result.url}`)] : []),
      row('Expires', kept ? 'never' : result.expiresAt.slice(0, 10)),
    ].join('\n'),
  )
}

const isSameProblem = (a: Diagnostic, b: Diagnostic) => a.code === b.code && a.message === b.message

/**
 * The one JSON line a failed `--json` run prints for the pipeline that called it: every problem the run reported, then
 * each error it stopped on that is not one of them. An uncoded error is left out when the run reported an error already,
 * since it only restates them, as `Generation failed: 1 error: …` does.
 */
function failureJson({ problems, error }: { problems: ReadonlyArray<Diagnostic>; error: unknown }): string {
  const reported = problems.some((problem) => problem.severity === 'error')
  const thrown = (error instanceof AggregateError ? error.errors : [error]).map((cause) => Diagnostics.from(cause))
  const stoppedOn = thrown.filter((diagnostic) => !(reported && diagnostic.code === Diagnostics.code.unknown))
  const diagnostics = [...problems, ...stoppedOn].filter((diagnostic, index, all) => all.findIndex((other) => isSameProblem(other, diagnostic)) === index)

  return JSON.stringify({ status: 'failed', diagnostics: diagnostics.map((diagnostic) => Diagnostics.serialize(diagnostic)) })
}

/** The CI token in `KUBB_TOKEN`, which names the project the build goes to. */
function resolveToken(): string {
  const token = process.env.KUBB_TOKEN
  if (token) return token

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidArgument,
    severity: 'error',
    message: 'A CI token for the project is required. Set KUBB_TOKEN.',
    help: 'Create a token for the project in Kubb Studio, under Settings › Organization › Integrations › CI, and set it as KUBB_TOKEN.',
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

/**
 * Generates the project, packs it, and publishes it to Kubb Studio with `@kubb/build`, in CI or locally, with a CI token.
 * Studio names the package after the project and works out the version. A `--json` run that fails prints the failure as JSON.
 */
export async function build(options: BuildOptions): Promise<void> {
  const logLevel = logLevelMap[options.logLevel ?? 'info']
  const write = options.json ? (line: string) => console.error(line) : (line: string) => console.log(line)
  // The steps below are the CI log. The run's summary and warnings show with --log-level verbose, its errors always.
  const summary = installSummary({
    logLevel: logLevel > logLevelMap.info ? logLevel : logLevelMap.silent,
    writer: createPlainWriter(write),
    version: kubbVersion,
  })
  const step = (message: string) => {
    if (logLevel > logLevelMap.silent) write(message)
  }
  const done = (message: string) => step(`✓ ${message}`)
  const problems: Array<Diagnostic> = []
  const run = createRun()
  summary.watch(run)
  const print = async () => {
    try {
      for await (const event of run.events) {
        const problem = event.type === eventName.diagnostic && getEventSource(event)
        if (problem) problems.push(problem)
        await summary.push(event)
        if (event.type === eventName.runDone && event.data.status !== 'failed') {
          done(`Generated ${pluralize(event.data.fileCount, 'file')} in ${formatMs(event.data.duration)}`)
        }
      }
    } catch (error) {
      // Output that cannot be printed stops the build with its error.
      run.cancel(error)
    }
  }
  const printed = print()

  try {
    const apiKey = resolveToken()
    const { configPath, configs } = await loadProjectConfigs(options)
    // The config's project folder, so the identity and the version do not depend on where the command runs.
    const root = getConfigFolder(resolve(configPath))
    const ci = resolveIdentity({ options, detected: detectCi(), root })
    const version = await resolveVersion({ options, root })
    const { createBuild } = await loadBuild({ roots: [root, process.cwd()] })
    const published = await createBuild({
      studioUrl: options.studioUrl,
      apiKey,
      configs,
      run,
      id: ci.id,
      name: ci.name,
      ...version,
      commit: ci.commit,
      baseId: ci.base?.id,
      repository: ci.repository,
      pullRequestNumber: ci.pullRequestNumber,
    })
      .publish()
      .finally(() => {
        run.close()
        return printed
      })
    run.signal.throwIfAborted()
    const result = toResult({ studioUrl: options.studioUrl, published, ci })

    done(`Packed ${[result.name, result.version].filter(Boolean).join('@') || 'the build'}`)
    done(`Published build ${result.number ? `#${result.number}` : result.id} for ${published.runner.name}${ci.commit ? `@${ci.commit.slice(0, 7)}` : ''}`)

    if (options.json) console.log(JSON.stringify(result))
    else printSummary({ result, kept: published.kept })
  } catch (error) {
    step('✖ Build failed')
    if (options.json) console.log(failureJson({ problems, error }))
    throw error
  }
}

export const run: CommandRunner<{ args: typeof command.args; extensions: {} }> = ({ values }) =>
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
