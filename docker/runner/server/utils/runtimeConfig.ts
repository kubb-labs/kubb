import path from 'node:path'
import process from 'node:process'

const defaultConfigPath = 'data/kubb.config.ts'

function parsePositiveIntegerEnv(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? '', 10)

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

export function resolveStudioRuntimeConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()) {
  const root = env.KUBB_RUNNER_ROOT ?? cwd
  const configPath = env.KUBB_RUNNER_CONFIG ?? defaultConfigPath

  return {
    studioUrl: env.KUBB_STUDIO_URL,
    configPath,
    resolvedConfigPath: path.resolve(root, configPath),
    maxRetryDelay: parsePositiveIntegerEnv(env.KUBB_RUNNER_RETRY_TIMEOUT),
    heartbeatInterval: parsePositiveIntegerEnv(env.KUBB_RUNNER_HEARTBEAT_INTERVAL),
    root,
    // Every filesystem/process capability is deny-by-default and must be explicitly granted by
    // the operator. Keep execution separate from writes: hooks can execute arbitrary local code.
    allowWrite: env.KUBB_RUNNER_ALLOW_WRITE === 'true',
    allowConfigEdit: env.KUBB_RUNNER_ALLOW_CONFIG_EDIT === 'true',
    allowInstall: env.KUBB_RUNNER_ALLOW_INSTALL === 'true',
    allowUpdate: env.KUBB_RUNNER_ALLOW_UPDATE === 'true',
    allowRemove: env.KUBB_RUNNER_ALLOW_REMOVE === 'true',
    allowSaveInput: env.KUBB_RUNNER_ALLOW_SAVE_INPUT === 'true',
    allowExec: env.KUBB_RUNNER_ALLOW_EXEC === 'true',
    allowRead: env.KUBB_RUNNER_ALLOW_READ === 'true',
    allowReadAst: env.KUBB_RUNNER_ALLOW_READ_AST === 'true',
    replicas: parsePositiveIntegerEnv(env.KUBB_RUNNER_MAX_CONCURRENT) ?? 1,
    hasSecret: Boolean(env.KUBB_RUNNER_SECRET),
    // A token Studio issued ahead of time, for a container nobody can approve a pairing code for.
    token: env.KUBB_RUNNER_TOKEN || undefined,
    runnerSlug: env.KUBB_RUNNER_SLUG || undefined,
  }
}
