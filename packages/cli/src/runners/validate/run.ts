import process from 'node:process'
import { relative, resolve } from 'node:path'
import { styleText } from 'node:util'
import { findConfigFile } from '@internals/shared'
import { toError } from '@internals/utils'
import { type Config, checkoutGitInput, type Diagnostic, Diagnostics, getInputKind, type Harness, resolveHarness } from '@kubb/core'
import { trackRun } from '../../telemetry.ts'
import { loadConfigs } from '../../config.ts'
import { pluralize } from '../../ui/text.ts'
import { logCommandSummary } from '../../ui/summary.ts'
import { logWarn, reportError } from '../../ui/log.ts'

export type ValidateOptions = {
  /**
   * Path, URL, or git input (`git+<repo>#<ref>:<path>`) of the specification to validate.
   */
  input: string
  configPath?: string
}

type Target = { adapter: Config['adapter']; input: string; harness?: Harness }

// As in `kubb generate`, the security rules apply once the config sets `security`, and a config without it warns.
function targetOf({ config, input }: { config: Config; input: string }): Target {
  const root = resolve(config.root || process.cwd())
  const resolved = getInputKind(input) === 'file' ? resolve(root, input) : input
  const harness = resolveHarness({ config: { root, input: resolved, security: config.security } })

  return { adapter: config.adapter, input: resolved, harness }
}

/** Prints a warning a harness reports while validating, such as a read the built-in deny list refuses. */
function logDiagnostic(diagnostic: Diagnostic): void {
  logWarn(Diagnostics.format(diagnostic).join('\n'))
}

/**
 * Loads the config from `--config`, or the one found by search. A found config that does not load must
 * not block validating a file, so it is skipped with a warning; an explicit `--config` still fails.
 */
async function loadValidateConfigs({ configPath, input }: { configPath?: string; input: string }) {
  const configFile = configPath ?? findConfigFile()
  if (!configFile) return undefined
  try {
    return await loadConfigs({ configPath: configFile, input })
  } catch (error) {
    if (configPath) throw error
    logWarn(
      [
        `Could not load ${relative(process.cwd(), configFile) || configFile}.`,
        ...Diagnostics.format(Diagnostics.from(error)),
        'Validating with the OpenAPI adapter, without the adapter and security rules of the config.',
        'Fix the config, or pass --config to stop on this error.',
      ].join('\n'),
    )
    return undefined
  }
}

async function validateTarget({ adapter, input, harness }: Target & { adapter: NonNullable<Target['adapter']> }): Promise<void> {
  const checkout = getInputKind(input) === 'git' ? await checkoutGitInput(input, undefined, { harness }) : undefined
  try {
    const scoped = checkout ? harness?.withFolder(checkout.dir) : harness
    await Diagnostics.scope(logDiagnostic, () => adapter.validate(checkout?.path ?? input, { throwOnError: true, harness: scoped }))
  } finally {
    await checkout?.dispose()
  }
}

/** The adapter and input pairs to validate: each one the config lists once, or OpenAPI when there is no config. */
async function resolveTargets({ configPath, input, onFallback }: ValidateOptions & { onFallback: () => void }): Promise<Array<Target>> {
  const loaded = await loadValidateConfigs({ configPath, input })
  if (!loaded) {
    onFallback()
    const { adapterOas } = await import('@kubb/adapter-oas')
    return [{ adapter: adapterOas(), input, harness: resolveHarness({ config: { root: process.cwd() } }) }]
  }
  // An array config often repeats one adapter, so each adapter and input pair is validated once.
  const unique = new Map(
    loaded.configs.map((config) => {
      const target = targetOf({ config, input })
      return [`${target.adapter?.name}\0${target.input}`, target] as const
    }),
  )
  if (!unique.size)
    throw new Diagnostics.Error({
      code: Diagnostics.code.configFailed,
      severity: 'error',
      message: 'The Kubb config contains no configurations to validate.',
    })
  return [...unique.values()]
}

/** Prints the failure, then a summary that says how to install the OpenAPI adapter when it is missing. */
function logFailure({
  error,
  input,
  adapterName,
  hrStart,
}: {
  error: unknown
  input: string
  adapterName: string | undefined
  hrStart: [number, number]
}): void {
  reportError(error, { stderr: true })
  const missingAdapter = adapterName === '@kubb/adapter-oas' && /(?:Cannot find|Cannot resolve|not found)[\s\S]*@kubb\/adapter-oas/.test(toError(error).message)
  logCommandSummary({
    title: missingAdapter ? 'Could not validate' : 'Validation failed',
    status: 'failed',
    hrStart,
    lines: [
      `  ${styleText('dim', 'Input')}    ${styleText('cyan', input)}`,
      `  ${styleText('dim', 'Adapter')}  ${adapterName ?? 'not configured'}${missingAdapter ? ' · not installed' : ''}`,
      ...(missingAdapter
        ? ['', 'Install it with:', styleText('cyan', '  npm install @kubb/adapter-oas'), styleText('cyan', '  pnpm add @kubb/adapter-oas')]
        : []),
    ],
  })
}

/**
 * Validates `input` with the configured adapters, falling back to OpenAPI when no config exists.
 * Sets exit code 1 on validation failure or missing dependency.
 */
export async function run({ input, configPath }: ValidateOptions): Promise<void> {
  const hrStart = process.hrtime()
  const report = trackRun({ command: 'validate', hrStart })
  let adapterName: string | undefined

  try {
    // The OpenAPI fallback is the adapter to name when loading it fails.
    const targets = await resolveTargets({ input, configPath, onFallback: () => (adapterName = '@kubb/adapter-oas') })
    for (const target of targets) {
      adapterName = target.adapter?.name
      if (!target.adapter)
        throw new Diagnostics.Error({
          code: Diagnostics.code.adapterRequired,
          severity: 'error',
          message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
        })
      await validateTarget({ ...target, adapter: target.adapter })
    }
    const specifications = new Set(targets.map((target) => target.input)).size
    const adapterNames = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
    await report({ status: 'success' })

    logCommandSummary({
      title: 'Validation passed',
      status: 'success',
      hrStart,
      lines: [
        `  ${styleText('bold', `${pluralize(specifications, 'specification')} validated`)}`,
        `  ${styleText('dim', 'Input')}    ${styleText('cyan', input)}`,
        `  ${styleText('dim', adapterNames.length === 1 ? 'Adapter' : 'Adapters')}  ${adapterNames.join(', ')}`,
      ],
    })
  } catch (error) {
    await report({ status: 'failed' })
    logFailure({ error, input, adapterName, hrStart })
    // `exitCode`, not `exit()`, so the telemetry payload queued by `report` is flushed first.
    process.exitCode = 1
  }
}
