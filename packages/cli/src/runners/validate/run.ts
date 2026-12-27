import process from 'node:process'
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { createEventSerializer, findConfigFile } from '@internals/shared'
import { formatMs, getElapsedMs, redactUrl, redactUrls, toError } from '@internals/utils'
import {
  type Config,
  checkoutGitInput,
  createHarness,
  type Diagnostic,
  type DiagnosticPosition,
  Diagnostics,
  type ProblemDiagnostic,
  getInputKind,
  type Harness,
} from '@kubb/core'
import { locateDiagnostics } from '../../loggers/specFrame.ts'
import { isRichOutput } from '../../utils/env.ts'
import { trackRun } from '../../telemetry.ts'
import { loadConfigs } from '../../config.ts'
import { pluralize } from '../../ui/text.ts'
import { emitRunEvent, emitRunResult } from '../../ui/commandRun.ts'
import { logCommandSummary } from '../../ui/summary.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'

export type ValidateOptions = {
  /**
   * Path, URL, or git input (`git+<repo>#<ref>:<path>`) of the specification to validate.
   */
  input: string
  configPath?: string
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
    await adapter.validate(checkout?.path ?? input, { throwOnError: true, harness: scoped }).catch((error: unknown) => {
      throw new Diagnostics.Error(Diagnostics.fromExtension(error, { kind: 'adapter', extension: adapter }))
    })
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

// Without the config, its adapter and its `security` limits do not apply, so the user has to know. On stderr, since stdout holds the result.
function warnSkippedConfig(error: unknown): void {
  const { code, message, cause } = Diagnostics.from(error)
  const reason = redactUrls(cause ? `${message}: ${cause.message}` : message).replace(/\.$/, '')

  const diagnostic: ProblemDiagnostic = {
    code,
    severity: 'warning',
    message: `${reason}. Validating with ${FALLBACK_ADAPTER}, without the config's adapter and \`security\` limits.`,
    help: 'Fix the config, or pass it with `--config` to stop when it does not load.',
  }
  emitDiagnostic({ diagnostic, position: undefined })
  console.warn(Diagnostics.format(diagnostic, { audience: isRichOutput() ? 'human' : 'agent' }).join('\n'))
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
        warnSkippedConfig(error)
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
      `  ${styleText('dim', 'Input')}    ${styleText('cyan', redactUrl(input))}`,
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
      `  ${styleText('dim', 'Input')}    ${styleText('cyan', redactUrl(input))}`,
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
export async function run({ input, configPath }: ValidateOptions): Promise<void> {
  const hrStart = process.hrtime()
  const plain = !isRichOutput()
  const report = trackRun({ command: 'validate', hrStart })
  let current: Target | undefined

  try {
    const targets = await loadTargets({ input, configPath })
    // One step for every target. A failed validation sends no end, so the step reads as failed.
    emitRunEvent({ type: 'kubb:step:start', data: { step: 'validate', label: `Validating ${redactUrl(input)}`, total: targets.length } })
    for (const [index, target] of targets.entries()) {
      current = target
      if (!target.adapter)
        throw new Diagnostics.Error({
          code: Diagnostics.code.adapterRequired,
          severity: 'error',
          message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
        })
      await validateTarget({ ...target, adapter: target.adapter })
      emitRunEvent({ type: 'kubb:step:progress', data: { step: 'validate', completed: index + 1, items: [target.adapter.name] } })
    }
    emitRunEvent({ type: 'kubb:step:end', data: { step: 'validate' } })
    await report({ status: 'success' })

    if (!plain) {
      printPassed({ input, targets, hrStart })
      return
    }
    const adapters = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
    printPlainResult({ status: 'success', input, adapters, hrStart, diagnostics: [] })
  } catch (error) {
    const { diagnostic, adapterName, missingAdapter } = describeFailure({ error, current })
    await report({ status: 'failed', diagnostics: [diagnostic] })
    // `exitCode`, not `exit()`, so the telemetry payload queued by `report` is flushed first.
    process.exitCode = exitCodeOf(error)
    const positions = await locateDiagnostics({
      adapter: current?.adapter,
      input: current?.input,
      root: current?.root ?? process.cwd(),
      diagnostics: [diagnostic],
    })
    emitDiagnostic({ diagnostic, position: positions.get(diagnostic) })
    if (!plain) {
      printFailed({ error, diagnostic, position: positions.get(diagnostic), input, adapterName, missingAdapter, hrStart })
      return
    }
    printPlainResult({ status: 'failed', input, adapters: adapterName ? [adapterName] : [], hrStart, diagnostics: [diagnostic], positions })
  }
}

// The failure as the run's events carry it, built as `kubb generate` builds its diagnostics.
function emitDiagnostic({ diagnostic, position }: { diagnostic: ProblemDiagnostic; position: DiagnosticPosition | undefined }): void {
  const diagnosticPositions = new WeakMap(position ? [[diagnostic, position]] : [])
  const event = createEventSerializer({ diagnosticPositions }).toEvent({ type: 'kubb:diagnostic', args: [{ diagnostic }] })
  if (event) emitRunEvent(event)
}

// A missing fallback adapter gets the install command as its fix, so the plain text shows it too.
function describeFailure({ error, current }: { error: unknown; current: Target | undefined }): {
  diagnostic: ProblemDiagnostic
  adapterName: string | undefined
  missingAdapter: boolean
} {
  const missingAdapter = !current && isMissingAdapter(error)
  const diagnostic = Diagnostics.from(error)
  if (missingAdapter) return { diagnostic: { ...diagnostic, help: INSTALL_HINT }, adapterName: FALLBACK_ADAPTER, missingAdapter }
  // The adapter's own name, as on success, rather than the package the fallback imports.
  return { diagnostic, adapterName: current?.adapter?.name, missingAdapter }
}

/** Prints the result as plain text on stdout, for CI, a pipe, or an AI coding agent. */
function printPlainResult({
  status,
  input,
  adapters,
  hrStart,
  diagnostics,
  positions,
}: {
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  hrStart: [number, number]
  diagnostics: Array<Diagnostic>
  positions?: ReadonlyMap<Diagnostic, DiagnosticPosition>
}): void {
  const durationMs = getElapsedMs(hrStart)
  const head = status === 'success' ? '✓ kubb validate' : '✗ kubb validate failed'
  const lines = [[head, redactUrl(input), adapters.join(', ') || undefined, formatMs(durationMs)].filter(Boolean).join(' · ')]
  for (const diagnostic of diagnostics) {
    lines.push('', ...Diagnostics.format(diagnostic, { audience: 'agent', position: positions?.get(diagnostic) }))
  }
  if (status === 'failed') lines.push('', 'next: fix the spec, then run `kubb validate` again')
  emitRunResult({ status, label: status === 'success' ? 'Validation passed' : 'Validation failed', errors: diagnostics.length, hrStart })
  console.log(lines.join('\n'))
}
