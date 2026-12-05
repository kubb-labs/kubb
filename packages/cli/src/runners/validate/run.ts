import process from 'node:process'
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { findConfigFile } from '@internals/shared'
import { formatMs, getElapsedMs, toError } from '@internals/utils'
import {
  type Config,
  checkoutGitInput,
  createHarness,
  type Diagnostic,
  type DiagnosticPosition,
  Diagnostics,
  getInputKind,
  type Harness,
  type SerializedDiagnostic,
} from '@kubb/core'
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
   * How to print the result: the `cli` summary or one `json` object on stdout.
   * @default 'cli'
   */
  reporter?: 'cli' | 'json'
  /**
   * Prints the `cli` result as plain text for an AI coding agent: the result on the first line, then the problem on
   * labeled rows. The command sets it when it detects an agent.
   */
  agent?: boolean
}

/** How the result prints: the `cli` summary, one `json` object, or plain text for an agent. */
type ResultFormat = 'cli' | 'json' | 'agent'

/** The `--reporter json` output of `kubb validate`. */
type ValidateReport = {
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  durationMs: number
  diagnostics: Array<SerializedDiagnostic>
}

type Target = { adapter: Config['adapter']; input: string; root: string; harness?: Harness }

// As in `kubb generate`, the security rules apply once the config sets `security`.
function targetOf({ config, input }: { config: Config; input: string }): Target {
  const root = resolve(config.root || process.cwd())
  const resolved = getInputKind(input) === 'file' ? resolve(root, input) : input
  const { security } = config
  const harness = security ? createHarness({ root, input: resolved, security }) : undefined

  return { adapter: config.adapter, input: resolved, root, harness }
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

const FALLBACK_ADAPTER = '@kubb/adapter-oas'
const INSTALL_HINT = `Install it with \`npm install ${FALLBACK_ADAPTER}\`.`

// The fallback adapter is an optional peer dependency, so its import fails when it is not installed.
function isMissingAdapter(error: unknown): boolean {
  return /(?:Cannot find|Cannot resolve|not found)[\s\S]*@kubb\/adapter-oas/.test(toError(error).message)
}

/**
 * The adapter and input pairs to validate: one per unique pair in the config, or `@kubb/adapter-oas` when no config
 * exists.
 */
async function loadTargets({ input, configPath }: { input: string; configPath?: string }): Promise<Array<Target>> {
  const configFile = configPath ?? findConfigFile()
  // A config found by search that does not load must not block validating a file; an explicit `--config` still fails.
  const loaded = configFile
    ? await loadConfigs({ configPath: configFile, input }).catch((error) => {
        if (configPath) throw error
      })
    : undefined
  if (!loaded) {
    const { adapterOas } = await import('@kubb/adapter-oas')
    return [{ adapter: adapterOas(), input, root: process.cwd() }]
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
  missingAdapter,
  hrStart,
}: {
  error: unknown
  diagnostic: Diagnostic
  position: DiagnosticPosition | undefined
  input: string
  adapterName: string | undefined
  missingAdapter: boolean
  hrStart: [number, number]
}): void {
  const message = toError(error).message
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
            styleText('cyan', `  npm install ${FALLBACK_ADAPTER}`),
            styleText('cyan', `  pnpm add ${FALLBACK_ADAPTER}`),
          ]
        : Diagnostics.format(diagnostic, { audience: 'human', position }).map((line) => `  ${line}`)),
    ],
  })
}

/**
 * Validates `input` with the configured adapters, falling back to OpenAPI when no config exists.
 * Exits the process with code 1 on validation failure or missing dependency.
 */
export async function run({ input, configPath, reporter = 'cli', agent = false }: ValidateOptions): Promise<void> {
  const hrStart = process.hrtime()
  const format: ResultFormat = reporter === 'cli' && agent ? 'agent' : reporter
  const report = trackRun({ command: 'validate', hrStart })
  let current: Target | undefined

  try {
    const targets = await loadTargets({ input, configPath })
    for (const target of targets) {
      current = target
      if (!target.adapter)
        throw new Diagnostics.Error({
          code: Diagnostics.code.adapterRequired,
          severity: 'error',
          message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
        })
      await validateTarget({ ...target, adapter: target.adapter })
    }
    await report({ status: 'success' })

    if (format === 'cli') {
      printPassed({ input, targets, hrStart })
      return
    }
    const adapters = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
    printResult({ format, status: 'success', input, adapters, hrStart, diagnostics: [] })
  } catch (error) {
    await report({ status: 'failed' })
    // `exitCode`, not `exit()`, so the telemetry payload queued by `report` is flushed first.
    process.exitCode = 1
    const { diagnostic, adapterName, missingAdapter } = describeFailure({ error, current })
    const positions = await locateDiagnostics({
      adapter: current?.adapter,
      input: current?.input,
      root: current?.root ?? process.cwd(),
      diagnostics: [diagnostic],
    })
    if (format === 'cli') {
      printFailed({ error, diagnostic, position: positions.get(diagnostic), input, adapterName, missingAdapter, hrStart })
      return
    }
    printResult({ format, status: 'failed', input, adapters: adapterName ? [adapterName] : [], hrStart, diagnostics: [diagnostic], positions })
  }
}

// A missing fallback adapter gets the install command as its fix, so `json` and the agent text show it too.
function describeFailure({ error, current }: { error: unknown; current: Target | undefined }): {
  diagnostic: Diagnostic
  adapterName: string | undefined
  missingAdapter: boolean
} {
  const missingAdapter = !current && isMissingAdapter(error)
  const diagnostic = Diagnostics.from(error)
  if (missingAdapter) return { diagnostic: { ...diagnostic, help: INSTALL_HINT }, adapterName: FALLBACK_ADAPTER, missingAdapter }
  // The adapter's own name, as on success, rather than the package the fallback imports.
  return { diagnostic, adapterName: current?.adapter?.name, missingAdapter }
}

/** Prints the result as one `json` object, or as plain text for an agent, on stdout. */
function printResult({
  format,
  status,
  input,
  adapters,
  hrStart,
  diagnostics,
  positions,
}: {
  format: Exclude<ResultFormat, 'cli'>
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  hrStart: [number, number]
  diagnostics: Array<Diagnostic>
  positions?: ReadonlyMap<Diagnostic, DiagnosticPosition>
}): void {
  const durationMs = getElapsedMs(hrStart)
  if (format === 'json') {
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
