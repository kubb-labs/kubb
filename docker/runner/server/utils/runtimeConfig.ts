import path from 'node:path'
import process from 'node:process'

const defaultConfigPath = 'data/kubb.config.ts'

function parsePositiveIntegerEnv(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? '', 10)

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

/** Old permission variables that still work, with the variable that replaced each. */
const deprecatedPermissionEnv = {
  KUBB_RUNNER_ALLOW_INSTALL: 'KUBB_RUNNER_ALLOW_ADD',
  KUBB_RUNNER_ALLOW_SAVE_INPUT: 'KUBB_RUNNER_ALLOW_INPUT_EDIT',
  KUBB_RUNNER_ALLOW_READ_AST: 'KUBB_RUNNER_ALLOW_READ_INPUT',
} as const

type PermissionEnv = (typeof deprecatedPermissionEnv)[keyof typeof deprecatedPermissionEnv]

function isGranted(env: NodeJS.ProcessEnv, name: PermissionEnv): boolean {
  const old = Object.entries(deprecatedPermissionEnv).find(([, current]) => current === name)?.[0]
  return env[name] === 'true' || (old !== undefined && env[old] === 'true')
}

/** One message for each old permission variable that is set. */
export function findDeprecatedEnv(env: NodeJS.ProcessEnv = process.env): Array<string> {
  return Object.entries(deprecatedPermissionEnv)
    .filter(([old]) => env[old] !== undefined)
    .map(([old, current]) => `${old} is deprecated and will be removed in a future version. Use ${current} instead.`)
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
    allowInstall: isGranted(env, 'KUBB_RUNNER_ALLOW_ADD'),
    allowUpdate: env.KUBB_RUNNER_ALLOW_UPDATE === 'true',
    allowRemove: env.KUBB_RUNNER_ALLOW_REMOVE === 'true',
    allowSaveInput: isGranted(env, 'KUBB_RUNNER_ALLOW_INPUT_EDIT'),
    allowExec: env.KUBB_RUNNER_ALLOW_EXEC === 'true',
    allowRead: env.KUBB_RUNNER_ALLOW_READ === 'true',
    allowReadAst: isGranted(env, 'KUBB_RUNNER_ALLOW_READ_INPUT'),
    replicas: parsePositiveIntegerEnv(env.KUBB_RUNNER_MAX_CONCURRENT) ?? 1,
    hasSecret: Boolean(env.KUBB_RUNNER_SECRET),
    // A token Studio issued ahead of time, for a container nobody can approve a pairing code for.
    token: env.KUBB_RUNNER_TOKEN || undefined,
    runnerSlug: env.KUBB_RUNNER_SLUG || undefined,
  }
}
