import { type BuildUploadMetadata, publicApiUrl, type PublishedBuild } from '@internals/shared'
import { type Config, Diagnostics, type Hookable, type KubbHooks } from '@kubb/core'
import { ofetch } from 'ofetch'
import { type BuildInput, type BuildResult, RunnerMessage, RunnerPermission, type RunnerPermissions } from './protocol.ts'
import type { Session } from './session.ts'

const EXCHANGE_TIMEOUT_MS = 30_000

/** The options `createBuild` of `@kubb/build` takes. */
export type RunnerBuildOptions = Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'> & {
  studioUrl?: string
  apiKey: string
  configs: Array<Config>
  hooks?: Hookable<KubbHooks>
  signal?: AbortSignal
}

/**
 * What a runner host passes as `loadBuild`: `@kubb/build`, whose `createBuild(options).publish()` generates, packs and publishes a build.
 */
export type BuildModule = {
  createBuild: (options: RunnerBuildOptions) => { publish: () => Promise<PublishedBuild> }
}

export type BuildContext = {
  options: {
    studioUrl?: string
    loadConfigs: () => Promise<Array<Config>>
    loadBuild?: () => Promise<BuildModule>
    hooks: Hookable<KubbHooks>
  }
  session: Session
  permissions: RunnerPermissions
  refuse: (input: { message: string; permission?: RunnerPermission }) => Promise<never>
  logCommand: (command: 'build', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
}

/**
 * Swaps the ID token Studio signed for a build run for a CI key, the way a GitHub Actions run swaps its own ID token.
 */
export async function exchangeIdToken({ studioUrl, idToken, signal }: { studioUrl: string; idToken: string; signal?: AbortSignal }): Promise<string> {
  const timeout = AbortSignal.timeout(EXCHANGE_TIMEOUT_MS)
  // A redirect would forward the ID token to wherever it points.
  const { ok, status, _data } = await ofetch.raw<{ token?: unknown; message?: string }>(publicApiUrl({ studioUrl, path: '/ci/token' }).href, {
    method: 'POST',
    body: { token: idToken },
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ignoreResponseError: true,
  })
  if (!ok || typeof _data?.token !== 'string') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: `Kubb Studio did not give the build a CI key (status ${status})${_data?.message ? `: ${_data.message}` : ''}`,
      help: 'Start the build again from Studio.',
    })
  }

  return _data.token
}

function isValidInput(input: BuildInput): boolean {
  if (typeof input.idToken !== 'string' || !input.idToken) return false
  if (input.bump !== undefined && input.version !== undefined) return false
  if (input.bump !== undefined && !['patch', 'minor', 'major'].includes(input.bump)) return false
  return input.version === undefined || (typeof input.version === 'string' && input.version.length > 0)
}

/**
 * Generates, packs and publishes one build for Studio. Marks the session active before its first `await`, so no
 * generation, install or save overlaps it. Without `allowExec` the formatter, the linter and `output.postGenerate` stay off.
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
  const { session, options, permissions } = context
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
  try {
    const loaded = await options.loadConfigs()
    const configs = permissions.allowExec
      ? loaded
      : loaded.map((config) => ({ ...config, output: { ...config.output, format: false as const, lint: false as const, postGenerate: [] } }))
    const { createBuild } = await options.loadBuild()
    const apiKey = await exchangeIdToken({ studioUrl: options.studioUrl, idToken: input.idToken, signal })
    const published = await createBuild({
      studioUrl: options.studioUrl,
      apiKey,
      configs,
      hooks: options.hooks,
      signal,
      // Studio files the build under the run's runner, so the CI identity only has to be unique.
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
    session.active = undefined
    settled.resolve()
  }
}
