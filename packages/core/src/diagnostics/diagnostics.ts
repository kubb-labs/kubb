import { AsyncLocalStorage } from 'node:async_hooks'
import { formatMs, getErrorChain, getErrorMessage, isObject, toError } from '@internals/utils'
import { type DiagnosticCode, diagnosticCode, docsUrl, explain, register } from './diagnostic-catalog.ts'
import { crashCodes, type DiagnosticPosition, format, serialize } from './format-diagnostic.ts'
import type { ExtensionKind, ExtensionMeta } from '../extension/extension.ts'
import { eventName, type KubbEventPayloads } from '../run/events.ts'
import type { Run } from '../run/create-run.ts'

/**
 * How serious a diagnostic is. `error` fails the generation, `warning` and `info`
 * are reported but do not.
 */
export type DiagnosticSeverity = 'error' | 'warning' | 'info'

/**
 * A human-readable explanation of a diagnostic code: a short title, what triggers it, and how
 * to resolve it. This is the source of truth the kubb.dev `/reference/diagnostics#<slug>` sections mirror, so
 * every code stays documented in one place. Adding a code without documenting it fails the build.
 */
export type DiagnosticDoc = {
  /**
   * Short title shown as the docs heading.
   */
  title: string
  /**
   * What triggers the diagnostic.
   */
  cause: string
  /**
   * The action that resolves it.
   */
  fix: string
}

/**
 * Points a diagnostic back into the source document. Inputs are parsed into an
 * object model with no line/column, so locations carry a JSON pointer the adapter
 * builds (the OAS adapter emits `#/components/schemas/Pet`). A `config` diagnostic
 * points at the Kubb config itself and so has no pointer.
 */
export type DiagnosticLocation =
  | {
      kind: 'schema'
      /**
       * RFC 6901 JSON pointer into the source document.
       */
      pointer: string
      /**
       * The original reference when the diagnostic stems from an unresolved one.
       */
      ref?: string | undefined
    }
  | {
      kind: 'operation' | 'document'
      /**
       * RFC 6901 JSON pointer into the source document.
       */
      pointer: string
    }
  | {
      kind: 'config'
    }

/**
 * What a diagnostic carries.
 * - `problem` is a generation issue shown to the user, and the only kind rendered as a problem.
 * - `performance` records a plugin's elapsed time.
 */
export type DiagnosticKind = 'problem' | 'performance'

/**
 * Codes that describe a generation problem: every {@link DiagnosticCode} except the
 * `performance` code, which rides on its own variant.
 */
export type ProblemCode = Exclude<DiagnosticCode, typeof diagnosticCode.performance>

/**
 * A generation problem collected during a run, gathered into the result instead of
 * aborting on the first failure.
 */
export type ProblemDiagnostic = {
  /**
   * @default 'problem'
   */
  kind?: 'problem' | undefined
  /**
   * Stable identifier for the problem, from the {@link diagnosticCode} catalog.
   */
  code: ProblemCode
  severity: DiagnosticSeverity
  message: string
  location?: DiagnosticLocation | undefined
  /**
   * A suggested fix, phrased as an action the user can take.
   */
  help?: string | undefined
  /**
   * Name of the plugin or subsystem that produced the diagnostic.
   */
  plugin?: string | undefined
  /** Issue tracker URL of the extension that crashed, from its `meta.issues`. */
  issues?: string | undefined
  /**
   * The underlying error, when the diagnostic wraps a thrown one.
   */
  cause?: Error | undefined
}

/**
 * A per-plugin performance record, built with {@link Diagnostics.performance}. The `performance`
 * kind keeps it out of the problem list. It feeds the per-plugin timings in the summary.
 */
export type PerformanceDiagnostic = {
  kind: 'performance'
  code: typeof diagnosticCode.performance
  severity: 'info'
  message: string
  /**
   * The plugin this measurement belongs to.
   */
  plugin: string
  /**
   * Milliseconds the plugin spent in its visitor and its `finalize`.
   */
  duration: number
}

/**
 * A structured record collected during a generation, discriminated on `kind`: a
 * {@link ProblemDiagnostic} for an issue, or a {@link PerformanceDiagnostic} for a per-plugin
 * timing.
 */
export type Diagnostic = ProblemDiagnostic | PerformanceDiagnostic

/**
 * Returns `true` when the diagnostic is a generation {@link ProblemDiagnostic}.
 *
 * @example
 * ```ts
 * if (isProblem(diagnostic)) {
 *   console.log(diagnostic.location)
 * }
 * ```
 */
const isProblem = (diagnostic: Diagnostic): diagnostic is ProblemDiagnostic => (diagnostic.kind ?? 'problem') === 'problem'

/**
 * Returns `true` when the diagnostic is a per-plugin {@link PerformanceDiagnostic}.
 *
 * @example
 * ```ts
 * const timings = diagnostics.filter(isPerformance)
 * ```
 */
const isPerformance = (diagnostic: Diagnostic): diagnostic is PerformanceDiagnostic => diagnostic.kind === 'performance'

const failedCode = {
  plugin: diagnosticCode.pluginFailed,
  adapter: diagnosticCode.adapterFailed,
} as const satisfies Record<ExtensionKind, ProblemCode>

const reporterKey = Symbol.for('kubb.diagnostics.reporter')

type ReporterHost = typeof globalThis & { [reporterKey]?: AsyncLocalStorage<(diagnostic: Diagnostic) => void> }

function toEventData({ problem, position }: { problem: ProblemDiagnostic; position?: DiagnosticPosition | undefined }): KubbEventPayloads['kubb:diagnostic'] {
  const { code, message, severity, location, help, plugin, issues } = problem
  return { code, message, severity, location, help, plugin, issues, position, docsUrl: code === diagnosticCode.unknown ? undefined : docsUrl(code) }
}

const countKey = { error: 'errors', warning: 'warnings', info: 'infos' } as const satisfies Record<DiagnosticSeverity, string>

/**
 * The optional details of a problem. Without a `code`, a problem gets the general one for its kind.
 */
export type ProblemOptions = Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location' | 'cause'>>

/**
 * An `Error` that carries a {@link Diagnostic}, so structured problems can flow
 * through the existing throw/catch paths while keeping their code and location.
 *
 * @example
 * ```ts
 * throw new Diagnostics.Error('No support for Pet.', { help: 'Exclude the schema.' })
 * ```
 */
export class DiagnosticError extends Error {
  diagnostic: ProblemDiagnostic

  constructor(message: string, options?: ProblemOptions)
  constructor(diagnostic: ProblemDiagnostic)
  constructor(problem: string | ProblemDiagnostic, options?: ProblemOptions) {
    // `KUBB_UNKNOWN` turns into `KUBB_PLUGIN_FAILED` or `KUBB_ADAPTER_FAILED` once Kubb knows which extension threw it.
    const diagnostic: ProblemDiagnostic =
      typeof problem === 'string' ? { code: diagnosticCode.unknown, severity: 'error', message: problem, ...options } : problem
    super(diagnostic.message, { cause: diagnostic.cause })
    this.name = 'DiagnosticError'
    this.diagnostic = diagnostic
  }
}

function isCoded(value: unknown): value is ProblemDiagnostic {
  return !(value instanceof Error) && isObject(value) && typeof value.code === 'string'
}

// An uncoded error keeps its own message, where `Diagnostics.from` takes the one of its root cause. The name tells a
// `TypeError` from a plain `Error`.
function fromThrown(value: unknown): ProblemDiagnostic {
  const problem = Diagnostics.from(value)
  if (problem.code !== diagnosticCode.unknown) return problem

  const error = toError(value)
  const own = Diagnostics.isError(error) ? error.diagnostic : { message: error.name === 'Error' ? error.message : `${error.name}: ${error.message}` }

  return { ...problem, ...own, cause: error }
}

// A plugin that loads another copy of `@kubb/core` (the project's own, beside a host such as the
// Studio runner) still reports into the run.
const reporterHost = globalThis as ReporterHost
const reporterStorage: AsyncLocalStorage<(diagnostic: Diagnostic) => void> = reporterHost[reporterKey] ?? new AsyncLocalStorage()
reporterHost[reporterKey] = reporterStorage

/**
 * Runs `fn`, and adds `plugin` to every diagnostic it reports without one.
 */
export function reportAs<T>(plugin: string, fn: () => T): T {
  const sink = reporterStorage.getStore()
  if (!sink) return fn()
  return reporterStorage.run((diagnostic) => sink(diagnostic.plugin ? diagnostic : { ...diagnostic, plugin }), fn)
}

/**
 * Helpers for working with {@link Diagnostic}s, plus the run-scoped sink
 * that lets deep code report a diagnostic without threading a callback.
 *
 * The sink lives in a single `AsyncLocalStorage` on `globalThis`, shared by every copy of `@kubb/core`.
 * `Diagnostics.scope` activates it for a run, so anything inside that run (the
 * adapter parse, a generator) reports through `Diagnostics.report` and lands
 * in the same run.
 *
 * @example Report a problem and continue
 * `Diagnostics.warn('Enum has no values.', { help: 'Add values to the enum.' })`
 *
 * @example Stop with a coded problem
 * ```ts
 * throw new Diagnostics.Error('`enumType` must be `literal` or `const`.', {
 *   code: Diagnostics.code.invalidPluginOptions,
 *   help: 'Correct `enumType` in your `kubb.config.ts`.',
 * })
 * ```
 */
export const Diagnostics = {
  /**
   * The diagnostic code catalog, exposed as `Diagnostics.code` (e.g. `Diagnostics.code.refNotFound`).
   */
  code: diagnosticCode,

  /**
   * Type guard for a generation {@link ProblemDiagnostic}.
   */
  isProblem,

  /**
   * Type guard for a per-plugin {@link PerformanceDiagnostic}.
   */
  isPerformance,

  Error: DiagnosticError,

  /**
   * Structural check for a {@link Diagnostics.Error}, including one thrown from a duplicated
   * `@kubb/core` copy where `instanceof` fails. Matches on the `name` and a `diagnostic`
   * that carries a `code`.
   */
  isError(error: unknown): error is DiagnosticError {
    if (error instanceof Diagnostics.Error) return true
    if (!(error instanceof Error) || error.name !== 'DiagnosticError') return false

    const diagnostic: unknown = 'diagnostic' in error ? error.diagnostic : undefined
    return isObject(diagnostic) && typeof diagnostic.code === 'string'
  },

  /**
   * Runs `fn` with `sink` as the active diagnostic sink for the whole async
   * subtree, so {@link Diagnostics.report} reaches it from anywhere inside.
   */
  scope<T>(sink: (diagnostic: Diagnostic) => void, fn: () => T): T {
    return reporterStorage.run(sink, fn)
  },

  /**
   * Collects a diagnostic into the active generation via the run-scoped sink, without throwing.
   * Returns `true` when a run consumed it, `false` when called outside a {@link Diagnostics.scope}
   * (so callers can fall back to throwing). Use a `warning`/`info` severity for non-fatal issues.
   * To send a diagnostic as an event right away, use {@link Diagnostics.emit} instead.
   */
  report(diagnostic: Diagnostic): boolean {
    const sink = reporterStorage.getStore()
    if (!sink) {
      return false
    }
    sink(diagnostic)
    return true
  },

  /**
   * Reports an error and continues, so a plugin can list several. The generation fails at the end. To stop the plugin
   * right away, throw a {@link Diagnostics.Error}.
   */
  error(message: string, options?: ProblemOptions): void {
    Diagnostics.report({ code: diagnosticCode.pluginFailed, severity: 'error', message, ...options })
  },

  /**
   * Reports a warning. It shows in the run summary and does not fail the generation.
   */
  warn(message: string, options?: ProblemOptions): void {
    Diagnostics.report({ code: diagnosticCode.pluginWarning, severity: 'warning', message, ...options })
  },

  /**
   * Reports a note. It shows in the run summary and does not fail the generation.
   */
  info(message: string, options?: ProblemOptions): void {
    Diagnostics.report({ code: diagnosticCode.pluginInfo, severity: 'info', message, ...options })
  },

  /**
   * Sends a problem, or any thrown value, as a `kubb:diagnostic` of `run`, so a reader shows it right away.
   * A thrown value without a code gets `KUBB_UNKNOWN`. To collect a diagnostic into the generation result from deep in a
   * run, use {@link Diagnostics.report} instead.
   */
  emit(run: Run | undefined, value: unknown, { position }: { position?: DiagnosticPosition | undefined } = {}): void {
    if (!run) return

    const problem = isCoded(value) ? value : fromThrown(value)
    run.emit({ type: eventName.diagnostic, data: toEventData({ problem, position }) }, problem)
  },

  /**
   * Coerces any thrown value into a {@link ProblemDiagnostic}. A {@link Diagnostics.Error}
   * keeps its structured data, and anything else becomes a `KUBB_UNKNOWN` error.
   */
  from(error: unknown): ProblemDiagnostic {
    // The hook emitter and the generation's AggregateError wrap the original, so walk the cause chain to
    // recover a Diagnostics.Error thrown deeper down. `root` tracks the deepest error so
    // the unknown diagnostic reports the original message and stack, not the wrapper's.
    const chain = getErrorChain(error)
    // Match structurally, not just by `instanceof`: a `Diagnostics.Error` thrown from a
    // duplicated `@kubb/core` copy (bundled into an adapter or plugin) is a different
    // class, but still carries the same `diagnostic`, so its code must survive.
    // The innermost one wins: it is where the problem started, and a wrapper only adds context.
    const coded = chain.findLast((current) => Diagnostics.isError(current))
    if (coded) {
      const { diagnostic } = coded
      // A crash thrown without a cause still needs a stack, so it points at itself.
      return diagnostic.cause || !crashCodes.has(diagnostic.code) ? diagnostic : { ...diagnostic, cause: coded }
    }
    const root = chain.at(-1)

    return {
      code: diagnosticCode.unknown,
      severity: 'error',
      message: root ? root.message : getErrorMessage(error),
      cause: root,
    }
  },

  /**
   * Coerces an error thrown by a plugin or adapter into a diagnostic attributed to it.
   * A structured {@link Diagnostics.Error} keeps its code. Any other error is a crash: it gets the
   * kind's `*_FAILED` code and the extension's `meta.issues` link, so the user reports it to the
   * extension's maintainers instead of to Kubb.
   */
  fromExtension(error: unknown, { kind, extension }: { kind: ExtensionKind; extension: { meta: ExtensionMeta } }): ProblemDiagnostic {
    const diagnostic = Diagnostics.from(error)
    const { name, issues } = extension.meta
    // `plugin` feeds the failed-plugin count, so an adapter is named in the message instead.
    const owner = kind === 'plugin' ? { plugin: diagnostic.plugin ?? name } : {}
    // An abort is the user canceling the run, not a crash.
    const crashed = diagnostic.code === diagnosticCode.unknown && diagnostic.cause?.name !== 'AbortError'
    const failed = Object.values<DiagnosticCode>(failedCode).includes(diagnostic.code)
    if (!crashed && !failed) {
      return { ...diagnostic, ...owner }
    }

    return {
      ...diagnostic,
      ...owner,
      code: crashed ? failedCode[kind] : diagnostic.code,
      message: crashed && kind !== 'plugin' ? `${kind} "${name}" crashed: ${diagnostic.message}` : diagnostic.message,
      ...(issues ? { issues } : {}),
    }
  },

  /**
   * Builds a per-plugin performance record, which the summary lists as a plugin timing.
   */
  performance({ plugin, duration }: { plugin: string; duration: number }): PerformanceDiagnostic {
    return {
      kind: 'performance',
      code: diagnosticCode.performance,
      severity: 'info',
      message: `${plugin} generated in ${formatMs(duration)}`,
      plugin,
      duration,
    }
  },

  /**
   * True when any diagnostic is an error, the severity that fails a generation. Non-error
   * diagnostics are ignored.
   */
  hasError(diagnostics: ReadonlyArray<Diagnostic>): boolean {
    return diagnostics.some((diagnostic) => diagnostic.severity === 'error')
  },

  /**
   * The problems that fail a generation: every `problem` diagnostic with the `error` severity, in the order they were reported.
   */
  errors(diagnostics: ReadonlyArray<Diagnostic>): Array<ProblemDiagnostic> {
    return diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')
  },

  /**
   * Names of the plugins that failed, deduped, derived from the error diagnostics
   * that carry a `plugin`.
   */
  failedPlugins(diagnostics: ReadonlyArray<Diagnostic>): Array<string> {
    return [...new Set(diagnostics.flatMap((diagnostic) => (diagnostic.severity === 'error' && diagnostic.plugin ? [diagnostic.plugin] : [])))]
  },

  /**
   * Counts `problem` diagnostics by severity for the run summary. `performance`
   * diagnostics are ignored.
   */
  count(diagnostics: ReadonlyArray<Diagnostic>): { errors: number; warnings: number; infos: number } {
    const counts = { errors: 0, warnings: 0, infos: 0 }
    for (const diagnostic of diagnostics.filter(isProblem)) {
      counts[countKey[diagnostic.severity]] += 1
    }
    return counts
  },

  /**
   * Drops duplicate `problem` diagnostics that share a code, location pointer, and
   * plugin, so the same issue reported across several passes is shown once. A problem
   * without a pointer is a duplicate only when its message matches too, so distinct
   * location-less warnings all survive. Non-problem diagnostics are always kept.
   */
  dedupe(diagnostics: ReadonlyArray<Diagnostic>): Array<Diagnostic> {
    const seen = new Set<string>()
    return diagnostics.filter((diagnostic) => {
      if (!isProblem(diagnostic)) return true
      const pointer = diagnostic.location && 'pointer' in diagnostic.location ? diagnostic.location.pointer : undefined
      // `''` is the root pointer, so presence, not truthiness, decides whether the message joins the key.
      const key = `${diagnostic.code}\0${pointer ?? ''}\0${diagnostic.plugin ?? ''}${pointer === undefined ? `\0${diagnostic.message}` : ''}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  },

  /**
   * Builds the kubb.dev docs URL for a diagnostic code, e.g.
   * `KUBB_REF_NOT_FOUND` → `https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found`.
   */
  docsUrl(code: string): string {
    return docsUrl(code)
  },

  /**
   * The catalog entry for a code: its title, cause, and fix. Mirrors the kubb.dev
   * `/reference/diagnostics#<slug>` section. `undefined` for a code that is not registered.
   */
  explain(code: DiagnosticCode): DiagnosticDoc | undefined {
    return explain(code)
  },

  /**
   * Adds the codes a package outside core owns to {@link Diagnostics.code}, with the texts that
   * {@link Diagnostics.format} and {@link Diagnostics.serialize} explain them with. Type the codes in
   * `Kubb.DiagnosticRegistry`.
   *
   * @example
   * ```ts
   * Diagnostics.register({ studioRefused: { code: 'KUBB_STUDIO_REFUSED', title, cause, fix } })
   * Diagnostics.code.studioRefused // 'KUBB_STUDIO_REFUSED'
   * ```
   */
  register,

  /**
   * Reduces a diagnostic to its JSON-safe fields plus a `docsUrl`, for machine-readable
   * consumers, with the catalog `title`, `cause`, and fix, and the `cause` error as `causes` and
   * `stack`. Absent optional fields are omitted.
   */
  serialize,

  /**
   * Renders a diagnostic as lines for an `agent` (the default) or a `human`. See {@link format}.
   */
  format,
}
