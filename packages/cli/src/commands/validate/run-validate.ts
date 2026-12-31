import process from 'node:process'
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { findConfigFile, loadConfigs } from '@kubb/core/internal'
import { exitCodeOf, isRichOutput, locateDiagnostics, trackRun } from '@kubb/core/internal/terminal'
import { formatMs, getElapsedMs, loadModule, pluralize, redactUrl, redactUrls, toError } from '@internals/utils'
import {
  type Config,
  checkoutGitInput,
  type Diagnostic,
  type DiagnosticPosition,
  Diagnostics,
  type ProblemDiagnostic,
  getInputKind,
  type SerializedDiagnostic,
} from '@kubb/core'
import { version } from '../../../package.json'
import { logCommandSummary } from '../../ui/command-summary.ts'

export type ValidateOptions = {
  /**
   * Path, URL, or git input (`git+<repo>#<ref>:<path>`) of the specification to validate.
   */
  input: string
  configPath?: string | undefined
  /**
   * Prints nothing, for a caller that prints the returned result itself, as `--json` does.
   * @default false
   */
  json?: boolean | undefined
}

/**
 * What `kubb validate --json` prints: whether the spec passed, and each problem with where it sits in the spec.
 */
export type ValidateResult = {
  status: 'success' | 'failed'
  /** The spec as it was passed, with the credentials of a URL left out. */
  input: string
  /** The names of the adapters that read the spec. */
  adapters: Array<string>
  diagnostics: Array<SerializedDiagnostic & { position?: DiagnosticPosition }>
  /** What to fix before the next run. Only on a failed result. */
  next?: string
}

type Target = { adapter: Config['adapter']; input: string; root: string }

function targetOf({ config, input }: { config: Config; input: string }): Target {
  const root = resolve(config.root || process.cwd())

  return { adapter: config.adapter, input: getInputKind(input) === 'file' ? resolve(root, input) : input, root }
}

async function validateTarget({ adapter, input }: { adapter: NonNullable<Target['adapter']>; input: string }): Promise<void> {
  const checkout = getInputKind(input) === 'git' ? await checkoutGitInput(input) : undefined
  try {
    await adapter.validate(checkout?.path ?? input, { throwOnError: true, root: checkout?.dir }).catch((error: unknown) => {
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

// Without the config, its adapter does not apply, so the user has to know.
function skippedConfigWarning(error: unknown): ProblemDiagnostic {
  const { code, message, cause } = Diagnostics.from(error)
  const reason = redactUrls(cause ? `${message}: ${cause.message}` : message).replace(/\.$/, '')

  return {
    code,
    severity: 'warning',
    message: `${reason}. Validating with ${FALLBACK_ADAPTER}, without the config's adapter.`,
    help: 'Fix the config, or pass it with `--config` to stop when it does not load.',
  }
}

/**
 * The adapter and input pairs to validate: one per unique pair in the config, or `@kubb/adapter-oas` when no config
 * exists. A config found by search that does not load goes to `onWarning`.
 */
async function loadTargets({
  input,
  configPath,
  onWarning,
}: {
  input: string
  configPath?: string | undefined
  onWarning: (warning: ProblemDiagnostic) => void
}): Promise<Array<Target>> {
  const configFile = configPath ?? findConfigFile()
  // A config found by search that does not load must not block validating a file; an explicit `--config` still fails.
  const loaded = configFile
    ? await loadConfigs({ configPath: configFile, input, loadModule }).catch((error: unknown) => {
        if (configPath) throw error
        onWarning(skippedConfigWarning(error))
        return undefined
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
      return [`${target.adapter?.name ?? ''}\0${target.input}`, target] as const
    }),
  )
  if (!unique.size) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configFailed,
      severity: 'error',
      message: 'The Kubb config contains no configurations to validate.',
    })
  }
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
 * Validates `input` with the configured adapters, falling back to OpenAPI when no config exists, and prints the result
 * unless `json`. Sets the exit code to 1 on validation failure or missing dependency.
 */
export async function run({ input, configPath, json = false }: ValidateOptions): Promise<ValidateResult> {
  const hrStart = process.hrtime()
  const plain = !isRichOutput()
  // `--json` prints nothing here: gunshi prints the returned result.
  const output = json ? 'none' : plain ? 'plain' : 'rich'
  const report = trackRun({ command: 'validate', hrStart, version })
  const warnings: Array<ProblemDiagnostic> = []
  // On stderr, since stdout holds the result. `--json` has the warning in the result instead.
  const onWarning = (warning: ProblemDiagnostic) => {
    warnings.push(warning)
    if (output !== 'none') console.warn(Diagnostics.format(warning, { audience: plain ? 'agent' : 'human' }).join('\n'))
  }
  let current: Target | undefined
  // Every adapter that got the spec, so a failed result also names the ones that passed before it.
  const attempted = new Set<string>()

  try {
    const targets = await loadTargets({ input, configPath, onWarning })
    for (const target of targets) {
      current = target
      const adapter = requireAdapter(target)
      attempted.add(adapter.name)
      await validateTarget({ adapter, input: target.input })
    }
    await report({ status: 'success' })

    const adapters = [...attempted]
    if (output === 'rich') printPassed({ input, targets, hrStart })
    if (output === 'plain') printPlainResult({ status: 'success', input, adapters, hrStart, diagnostics: [] })

    return { status: 'success', input: redactUrl(input), adapters, diagnostics: warnings.map((warning) => Diagnostics.serialize(warning)) }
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
    const position = positions.get(diagnostic)
    if (adapterName) attempted.add(adapterName)
    const adapters = [...attempted]
    const nextStep = failureNextStep({ current, missingAdapter })
    if (output === 'rich') printFailed({ error, diagnostic, position, input, adapterName, missingAdapter, hrStart })
    if (output === 'plain') printPlainResult({ status: 'failed', input, adapters, hrStart, diagnostics: [diagnostic], positions, nextStep })

    return {
      status: 'failed',
      input: redactUrl(input),
      adapters,
      diagnostics: [...warnings.map((warning) => Diagnostics.serialize(warning)), { ...Diagnostics.serialize(diagnostic), ...(position && { position }) }],
      next: `${nextStep}, then run \`kubb validate\` again`,
    }
  }
}

/** The adapter of a target. A config without one cannot validate, so that throws. */
function requireAdapter(target: Target): NonNullable<Target['adapter']> {
  if (target.adapter) return target.adapter

  throw new Diagnostics.Error({
    code: Diagnostics.code.adapterRequired,
    severity: 'error',
    message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
  })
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

/** What to fix before the next run: the spec once an adapter read it, otherwise what kept Kubb from getting that far. */
function failureNextStep({ current, missingAdapter }: { current: Target | undefined; missingAdapter: boolean }): string {
  if (missingAdapter) return `install \`${FALLBACK_ADAPTER}\``

  return current?.adapter ? 'fix the spec' : 'fix the config'
}

/** Prints the result as plain text on stdout, for CI, a pipe, or an AI coding agent. */
function printPlainResult({
  status,
  input,
  adapters,
  hrStart,
  diagnostics,
  positions,
  nextStep,
}: {
  status: 'success' | 'failed'
  input: string
  adapters: Array<string>
  hrStart: [number, number]
  diagnostics: Array<Diagnostic>
  positions?: ReadonlyMap<Diagnostic, DiagnosticPosition>
  nextStep?: string
}): void {
  const durationMs = getElapsedMs(hrStart)
  const head = status === 'success' ? '✓ kubb validate' : '✗ kubb validate failed'
  const lines = [[head, redactUrl(input), adapters.join(', ') || undefined, formatMs(durationMs)].filter(Boolean).join(' · ')]
  for (const diagnostic of diagnostics) {
    lines.push('', ...Diagnostics.format(diagnostic, { audience: 'agent', position: positions?.get(diagnostic) }))
  }
  if (nextStep) lines.push('', `next: ${nextStep}, then run \`kubb validate\` again`)
  console.log(lines.join('\n'))
}
