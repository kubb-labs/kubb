import process from 'node:process'
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { findConfigFile } from '@internals/shared'
import { toError } from '@internals/utils'
import { formatMs, getElapsedMs } from '@internals/utils'
import { type Config, checkoutGitInput, createHarness, type Diagnostic, type DiagnosticPosition, Diagnostics, getInputKind, type Harness } from '@kubb/core'
import { locateDiagnostics } from '../../loggers/specFrame.ts'
import { trackRun } from '../../telemetry.ts'
import { loadConfigs } from '../../config.ts'
import { pluralize } from '../../ui/text.ts'
import { logCommandSummary } from '../../ui/summary.ts'

export type ValidateOptions = {
  /**
   * Path, URL, or git input (`git+<repo>#<ref>:<path>`) of the specification to validate.
   */
  input: string
  configPath?: string
  /**
   * How to print the result: the `cli` summary, one `json` object on stdout, or plain `agent` text.
   * @default 'cli'
   */
  reporter?: 'cli' | 'json' | 'agent'
}

/** The `--reporter json` output of `kubb validate`. */
type ValidateReport = {
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  durationMs: number
  diagnostics: Array<ReturnType<typeof Diagnostics.serialize>>
}

type Target = { adapter: Config['adapter']; input: string; harness?: Harness }

// As in `kubb generate`, the security rules apply once the config sets `security`.
function targetOf({ config, input }: { config: Config; input: string }): Target {
  const root = resolve(config.root || process.cwd())
  const resolved = getInputKind(input) === 'file' ? resolve(root, input) : input
  const { security } = config
  const harness = security ? createHarness({ root, input: resolved, security }) : undefined

  return { adapter: config.adapter, input: resolved, harness }
}

async function validateTarget({ adapter, input, harness }: Target & { adapter: NonNullable<Target['adapter']> }): Promise<void> {
  const checkout = getInputKind(input) === 'git' ? await checkoutGitInput(input, undefined, { harness }) : undefined
  try {
    const scoped = checkout ? harness?.withFolder(checkout.dir) : harness
    await adapter.validate(checkout?.path ?? input, { throwOnError: true, harness: scoped })
  } finally {
    await checkout?.dispose()
  }
}

/**
 * The adapter and input pairs to validate: one per unique pair in the config, or `@kubb/adapter-oas` when no config
 * exists. `state.adapterName` names the adapter being loaded or run, so a failure can say which one.
 */
async function loadTargets({ input, configPath, state }: { input: string; configPath?: string; state: { adapterName?: string } }): Promise<Array<Target>> {
  const configFile = configPath ?? findConfigFile()
  // A config found by search that does not load must not block validating a file; an explicit `--config` still fails.
  const loaded = configFile
    ? await loadConfigs({ configPath: configFile, input }).catch((error) => {
        if (configPath) throw error
      })
    : undefined
  if (!loaded) {
    state.adapterName = '@kubb/adapter-oas'
    const { adapterOas } = await import('@kubb/adapter-oas')
    return [{ adapter: adapterOas(), input }]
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

function printPassed({ input, targets, hrStart }: { input: string; targets: Array<Target>; hrStart: [number, number] }): void {
  const specifications = new Set(targets.map((target) => target.input)).size
  const adapterNames = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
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
}

function printFailed({
  error,
  diagnostic,
  position,
  input,
  adapterName,
  hrStart,
}: {
  error: unknown
  diagnostic: Diagnostic
  position: DiagnosticPosition | undefined
  input: string
  adapterName: string | undefined
  hrStart: [number, number]
}): void {
  const message = toError(error).message
  const missingAdapter = adapterName === '@kubb/adapter-oas' && /(?:Cannot find|Cannot resolve|not found)[\s\S]*@kubb\/adapter-oas/.test(message)
  logCommandSummary({
    title: missingAdapter ? 'Could not validate' : 'Validation failed',
    status: 'failed',
    hrStart,
    lines: [
      `  ${styleText('dim', 'Input')}    ${styleText('cyan', input)}`,
      `  ${styleText('dim', 'Adapter')}  ${adapterName ?? 'not configured'}${missingAdapter ? ' · not installed' : ''}`,
      '',
      styleText('bold', missingAdapter ? 'Required package' : 'Validation error'),
      ...(missingAdapter
        ? [
            `  ${styleText('red', message)}`,
            '',
            'Install it with:',
            styleText('cyan', '  npm install @kubb/adapter-oas'),
            styleText('cyan', '  pnpm add @kubb/adapter-oas'),
          ]
        : Diagnostics.format(diagnostic, { audience: 'human', position }).map((line) => `  ${line}`)),
    ],
  })
}

/**
 * Validates `input` with the configured adapters, falling back to OpenAPI when no config exists.
 * Exits the process with code 1 on validation failure or missing dependency.
 */
export async function run({ input, configPath, reporter = 'cli' }: ValidateOptions): Promise<void> {
  const hrStart = process.hrtime()
  const report = trackRun({ command: 'validate', hrStart })
  const state: { adapterName?: string } = {}
  let current: Target | undefined

  try {
    const targets = await loadTargets({ input, configPath, state })
    for (const target of targets) {
      current = target
      state.adapterName = target.adapter?.name
      if (!target.adapter)
        throw new Diagnostics.Error({
          code: Diagnostics.code.adapterRequired,
          severity: 'error',
          message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
        })
      await validateTarget({ ...target, adapter: target.adapter })
    }
    await report({ status: 'success' })

    if (reporter === 'cli') return printPassed({ input, targets, hrStart })
    const adapters = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
    printResult({ reporter, status: 'success', input, adapters, hrStart, diagnostics: [] })
  } catch (error) {
    await report({ status: 'failed' })
    // `exitCode`, not `exit()`, so the telemetry payload queued by `report` is flushed first.
    process.exitCode = 1
    const diagnostic = Diagnostics.from(error)
    const positions = await locateDiagnostics({ adapter: current?.adapter, input: current?.input, diagnostics: [diagnostic] })
    if (reporter === 'cli') {
      return printFailed({ error, diagnostic, position: positions.get(diagnostic), input, adapterName: state.adapterName, hrStart })
    }
    // The adapter's own name, as on success, rather than the package the fallback imports.
    const name = current?.adapter?.name ?? state.adapterName
    printResult({ reporter, status: 'failed', input, adapters: name ? [name] : [], hrStart, diagnostics: [diagnostic], positions })
  }
}

/** Prints the result for `--reporter json` or `--reporter agent`, on stdout. */
function printResult({
  reporter,
  status,
  input,
  adapters,
  hrStart,
  diagnostics,
  positions,
}: {
  reporter: 'json' | 'agent'
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  hrStart: [number, number]
  diagnostics: Array<Diagnostic>
  positions?: ReadonlyMap<Diagnostic, { file: string; line: number; column: number }>
}): void {
  const durationMs = getElapsedMs(hrStart)
  if (reporter === 'json') {
    const result: ValidateReport = {
      status,
      input,
      adapters,
      durationMs,
      diagnostics: diagnostics.map((diagnostic) => Diagnostics.serialize(diagnostic, { position: positions?.get(diagnostic) })),
    }
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return
  }
  const head = status === 'success' ? '✓ kubb validate' : '✗ kubb validate failed'
  const lines = [[head, input, adapters.join(', ') || undefined, formatMs(durationMs)].filter(Boolean).join(' · ')]
  for (const diagnostic of diagnostics) {
    lines.push('', ...Diagnostics.format(diagnostic, { audience: 'agent', position: positions?.get(diagnostic) }))
  }
  if (status === 'failed') lines.push('', 'next: fix the spec, then run `kubb validate` again')
  console.log(lines.join('\n'))
}
