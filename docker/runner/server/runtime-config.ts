import path from 'node:path'
import process from 'node:process'
import type { ConnectRunnerOptions } from '@kubb/studio'

const defaultConfigPath = 'data/kubb.config.ts'

export type Permissions = Required<NonNullable<ConnectRunnerOptions['permissions']>>

export type RuntimeConfigOptions = {
  env?: Partial<NodeJS.ProcessEnv> | undefined
  /** The project root when `KUBB_RUNNER_ROOT` is unset. */
  cwd?: string | undefined
}

function parsePositiveInteger(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? '', 10)

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

/**
 * What the runner's environment variables resolve to, read once at boot.
 */
class RuntimeConfig {
  readonly #env: Partial<NodeJS.ProcessEnv>

  readonly studioUrl: string | undefined
  readonly root: string
  readonly configPath: string
  readonly resolvedConfigPath: string
  readonly maxRetryDelay: number | undefined
  readonly heartbeatInterval: number | undefined
  readonly replicas: number
  readonly hasSecret: boolean
  /** A token Studio issued ahead of time, for a container nobody can approve a pairing code for. */
  readonly token: string | undefined
  readonly runnerSlug: string | undefined

  constructor({ env = process.env, cwd = process.cwd() }: RuntimeConfigOptions = {}) {
    this.#env = env
    this.studioUrl = env.KUBB_STUDIO_URL
    this.root = env.KUBB_RUNNER_ROOT ?? cwd
    this.configPath = env.KUBB_RUNNER_CONFIG ?? defaultConfigPath
    this.resolvedConfigPath = path.resolve(this.root, this.configPath)
    this.maxRetryDelay = parsePositiveInteger(env.KUBB_RUNNER_RETRY_TIMEOUT)
    this.heartbeatInterval = parsePositiveInteger(env.KUBB_RUNNER_HEARTBEAT_INTERVAL)
    this.replicas = parsePositiveInteger(env.KUBB_RUNNER_MAX_CONCURRENT) ?? 1
    this.hasSecret = Boolean(env.KUBB_RUNNER_SECRET)
    this.token = env.KUBB_RUNNER_TOKEN || undefined
    this.runnerSlug = env.KUBB_RUNNER_SLUG || undefined
  }

  /**
   * Every filesystem and process capability is denied by default and must be granted by the
   * operator. Execution stays separate from writes: hooks can execute arbitrary local code.
   */
  get permissions(): Permissions {
    const env = this.#env

    return {
      allowWrite: env.KUBB_RUNNER_ALLOW_WRITE === 'true',
      allowConfigEdit: env.KUBB_RUNNER_ALLOW_CONFIG_EDIT === 'true',
      allowAdd: env.KUBB_RUNNER_ALLOW_ADD === 'true',
      allowUpdate: env.KUBB_RUNNER_ALLOW_UPDATE === 'true',
      allowRemove: env.KUBB_RUNNER_ALLOW_REMOVE === 'true',
      allowInputEdit: env.KUBB_RUNNER_ALLOW_INPUT_EDIT === 'true',
      allowExec: env.KUBB_RUNNER_ALLOW_EXEC === 'true',
      allowRead: env.KUBB_RUNNER_ALLOW_READ === 'true',
      allowReadInput: env.KUBB_RUNNER_ALLOW_READ_INPUT === 'true',
    }
  }
}

export type { RuntimeConfig }

export function createRuntimeConfig(options?: RuntimeConfigOptions): RuntimeConfig {
  return new RuntimeConfig(options)
}
