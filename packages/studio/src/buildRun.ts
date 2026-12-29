import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { type BuildUploadMetadata, publicApiUrl, type PublishedBuild } from '@internals/shared'
import { type Config, Diagnostics, type Harness, type Hookable, type KubbHooks, type ProblemCode } from '@kubb/core'
import { ofetch } from 'ofetch'
import { withoutExec } from './generations.ts'
import { runnerHarness } from './harness/runnerHarness.ts'
import { type Checkout, checkoutManagedInput } from './managedInput.ts'
import { type BuildInput, type BuildResult, RunnerMessage, RunnerPermission, type RunnerPermissions, type RunnerType } from './protocol.ts'
import type { Session } from './session.ts'

const EXCHANGE_TIMEOUT_MS = 30_000
const MAX_MESSAGE_LENGTH = 200
const MAX_VERSION_LENGTH = 256

/** The options `createBuild` of `@kubb/build` takes. */
export type RunnerBuildOptions = Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'> & {
  studioUrl?: string
  apiKey: string
  configs: Array<Config>
  hooks?: Hookable<KubbHooks>
  signal?: AbortSignal
  harness?: Harness
}

/** What a runner host passes as `loadBuild`: `@kubb/build`, whose `createBuild(options).publish()` generates, packs and publishes a build. */
export type BuildModule = {
  createBuild: (options: RunnerBuildOptions) => { publish: () => Promise<PublishedBuild> }
}

export type BuildContext = {
  options: {
    studioUrl?: string
    /** The project folder. A config's relative `root` resolves from here, not from the process's working directory. */
    root: string
    loadConfigs: () => Promise<Array<Config>>
    loadBuild?: () => Promise<BuildModule>
    hooks: Hookable<KubbHooks>
  }
  session: Session
  runnerType: RunnerType
  permissions: RunnerPermissions
  refuse: (input: { message: string; permission?: RunnerPermission; code?: ProblemCode }) => Promise<never>
  logCommand: (command: 'build', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
}

/** Swaps the ID token Studio signed for a build run for a CI key, the way a GitHub Actions run swaps its own ID token. */
async function exchangeIdToken({ studioUrl, idToken, signal }: { studioUrl: string; idToken: string; signal?: AbortSignal }): Promise<string> {
  const timeout = AbortSignal.timeout(EXCHANGE_TIMEOUT_MS)
  // A redirect would forward the ID token to wherever it points.
  const { ok, status, _data } = await ofetch.raw<{ token?: unknown; message?: unknown }>(publicApiUrl({ studioUrl, path: '/ci/token' }).href, {
    method: 'POST',
    body: { token: idToken },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ignoreResponseError: true,
  })
  if (!ok || typeof _data?.token !== 'string') {
    const reason = typeof _data?.message === 'string' ? stripVTControlCharacters(_data.message).slice(0, MAX_MESSAGE_LENGTH) : ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: `Kubb Studio did not give the build a CI key (status ${status})${reason ? `: ${reason}` : ''}`,
      help: 'Start the build again from Studio.',
    })
  }

  return _data.token
}

function isValidVersion(version: unknown): boolean {
  return typeof version === 'string' && version.length > 0 && version.length <= MAX_VERSION_LENGTH
}

function isValidInput(input: BuildInput): boolean {
  if (typeof input.idToken !== 'string' || !input.idToken) return false
  if (input.bump === undefined) return input.version === undefined || isValidVersion(input.version)
  return input.version === undefined && ['patch', 'minor', 'major'].includes(input.bump)
}

// Points each git input at its own checkout, which it adds to `checkouts`.
async function checkoutInputs({
  configs,
  checkouts,
  signal,
  refuse,
}: {
  configs: Array<Config>
  checkouts: Array<Checkout>
  signal: AbortSignal
  refuse: BuildContext['refuse']
}): Promise<Array<Config>> {
  const checkedOut: Array<Config> = []
  for (const config of configs) {
    const checkout = await checkoutManagedInput({ input: config.input, signal, refuse })
    if (checkout) checkouts.push(checkout)
    checkedOut.push(checkout ? { ...config, input: checkout.path } : config)
  }

  return checkedOut
}

/**
 * Generates, packs and publishes one build for Studio. Marks the session active before its first `await`, so no
 * generation, install or save overlaps it. Without `allowExec` the formatter, the linter and `output.postGenerate` stay off.
 * The spec reads what {@link runnerHarness} allows, as in a generation.
 */
export async function runBuild({
  input,
  controller,
  context,
}: {
  input: BuildInput
  controller: AbortController
  context: BuildContext
}): Promise<BuildResult> {
  const { session, options, permissions, runnerType } = context
  if (!input.run.id) return context.refuse({ message: RunnerMessage.RUN_REQUIRED })
  if (!isValidInput(input)) return context.refuse({ message: RunnerMessage.BUILD_REQUEST_INVALID })
  if (!permissions.allowWrite) return context.refuse({ message: RunnerMessage.BUILD_NOT_ALLOWED, permission: RunnerPermission.WRITE })
  if (!options.loadBuild || !options.studioUrl) return context.refuse({ message: RunnerMessage.BUILD_UNAVAILABLE })
  if (session.active) return context.refuse({ message: RunnerMessage.GENERATION_IN_PROGRESS })
  if (session.install) return context.refuse({ message: RunnerMessage.INSTALL_IN_PROGRESS })
  if (session.saving) return context.refuse({ message: RunnerMessage.SAVE_IN_PROGRESS })

  const settled = Promise.withResolvers<void>()
  session.active = { runId: input.run.id, abort: () => controller.abort(new Error('Build canceled')), settled: settled.promise }
  const { signal } = controller
  // Filled as each one is made, so a checkout that fails still releases the ones before it.
  const checkouts: Array<Checkout> = []
  try {
    // The Docker runner starts in /kubb/runner while the project lives in /kubb/runner/data, so `root: '.'` must not resolve from the cwd.
    const loaded = (await options.loadConfigs()).map((config) => ({ ...config, root: path.resolve(options.root, config.root ?? '.') }))
    const allowed = permissions.allowExec ? loaded : loaded.map(withoutExec)
    const { createBuild } = await options.loadBuild()
    const apiKey = await exchangeIdToken({ studioUrl: options.studioUrl, idToken: input.idToken, signal })
    const configs = runnerType === 'managed' ? await checkoutInputs({ configs: allowed, checkouts, signal, refuse: context.refuse }) : allowed
    const published = await createBuild({
      studioUrl: options.studioUrl,
      apiKey,
      configs,
      hooks: options.hooks,
      signal,
      harness: runnerHarness({ runnerType, root: options.root, configs: loaded, checkoutDirs: checkouts.map(({ dir }) => dir) }),
      // Studio files a build of a run under the runner it asked, not under a CI runner this id names, so the id only has to be unique.
      id: `studio:${input.run.id}`,
      name: `Studio run ${input.run.id}`,
      ...(input.bump && { bump: input.bump }),
      ...(input.version && { version: input.version }),
    }).publish()
    await context.logCommand('build', `published ${published.version ?? 'a build'}`, input.requestedBy)

    return { build: published }
  } catch (error) {
    await context.logCommand('build', 'build failed', input.requestedBy, true)
    throw error
  } finally {
    // A temporary folder that stays behind does not turn a published build into a failed one.
    await Promise.allSettled(checkouts.map((checkout) => checkout.dispose()))
    session.active = undefined
    settled.resolve()
  }
}
