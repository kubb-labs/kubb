import type { DeprecatedGenerationEventType, GenerationEventPayloads, GenerationEventType } from './generationEvents.ts'
import { upgradeEvent } from './upgradeEvent.ts'

/**
 * A step of one generation. The list is open: a runner can send a step this timeline has no label for.
 */
export type StepKey = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | 'result' | (string & {})

/**
 * One line under a step. `detail` is a short note after the text, such as a problem's code or `exit code 2`, and
 * `rows` are the labeled rows of a problem.
 */
export type StepLine = {
  level: 'info' | 'success' | 'warn' | 'error' | 'output'
  text: string
  detail?: string
  /**
   * Milliseconds the line's work took, such as one plugin or one command.
   */
  duration?: number
  /**
   * The terminal shows the line only with `--verbose`.
   */
  verbose?: boolean
  /**
   * Set on a warning, an error, or a coded problem, which the terminal prints itself with a code frame.
   */
  isProblem?: true
  rows?: Array<{ label: 'at' | 'fix' | 'docs'; text: string }>
  timestamp: number
}

/**
 * One step as the terminal and Kubb Studio show it: a heading, an optional detail, how long it took, and its lines.
 */
export type Step = {
  key: StepKey
  status: 'running' | 'done' | 'warning' | 'failed'
  label: string
  detail?: string
  duration?: number
  lines: Array<StepLine>
}

/**
 * An event the timeline reads: a generation event as the Kubb Studio stream sends it, with the time it happened. An
 * event under a name an older runner sends is upgraded first.
 */
export type TimelineEvent = { type: GenerationEventType | DeprecatedGenerationEventType; data: unknown; timestamp: number }

type TimelineEventOf<TType extends GenerationEventType> = { type: TType; data: GenerationEventPayloads[TType]; timestamp: number }

type DiagnosticPayload = GenerationEventPayloads['kubb:diagnostic']

type StepEndPayload = GenerationEventPayloads['kubb:step:end']

type ActionEndPayload = GenerationEventPayloads['kubb:action:end']

// What the events say about one step so far. `problem` is the worst level reported while the step was open, and
// `total`, `completed`, and `failedNames` count its plugins, files, or commands.
type StepState = {
  key: StepKey
  start: number
  end?: number
  lines: Array<StepLine>
  problem?: 'warn' | 'error'
  total: number
  completed: number
  failedNames: Array<string>
  detail?: string
  // The heading a runner sent for a step without a label here.
  label?: string
}

type StepLabel = { label: string; detail?: string }

type StepLabels = { [key: string]: (state: StepState, status: Step['status']) => StepLabel }

const SEVERITY_LEVELS = new Map<string, StepLine['level']>([
  ['error', 'error'],
  ['warning', 'warn'],
])

function pluralize({ count, noun }: { count: number; noun: string }): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function joinDetail(...parts: Array<string | false | undefined>): string | undefined {
  return parts.filter(Boolean).join(' · ') || undefined
}

// `Formatting`, `Formatting failed`, or `Formatted`.
function statusLabel({ status, running, done }: { status: Step['status']; running: string; done: string }): string {
  if (status === 'running') return running
  if (status === 'failed') return `${running} failed`

  return done
}

// A returned `detail` replaces the step's own.
const STEP_LABELS = {
  parse: (_state, status) => ({ label: statusLabel({ status, running: 'Parsing spec', done: 'Parsed spec' }) }),
  plugins: ({ completed, total, failedNames }, status) => {
    if (status === 'running') return { label: 'Running plugins', detail: `${completed}/${total}` }
    if (failedNames.length) return { label: `${failedNames.length} of ${pluralize({ count: total, noun: 'plugin' })} failed`, detail: failedNames.join(', ') }

    return { label: `Ran ${pluralize({ count: completed, noun: 'plugin' })}` }
  },
  files: ({ completed, total }, status) => {
    if (status === 'running') return { label: 'Writing files', detail: `${completed}/${total}` }

    return { label: statusLabel({ status, running: 'Writing files', done: `Wrote ${pluralize({ count: completed, noun: 'file' })}` }) }
  },
  format: (_state, status) => ({ label: statusLabel({ status, running: 'Formatting', done: 'Formatted' }) }),
  lint: (_state, status) => ({ label: statusLabel({ status, running: 'Linting', done: 'Linted' }) }),
  commands: ({ total, failedNames }, status) => {
    const commands = pluralize({ count: total, noun: 'post-generate command' })
    if (status === 'running') return { label: 'Running post-generate commands' }
    if (status !== 'failed') return { label: `Ran ${commands}` }
    if (total > 1) return { label: `${failedNames.length || 1} of ${commands} failed` }

    return { label: 'Post-generate command failed' }
  },
} satisfies StepLabels

type ResultPayload = GenerationEventPayloads['kubb:result']

function problemCounts({ errors, warnings }: ResultPayload): string | undefined {
  return joinDetail(!!errors && pluralize({ count: errors, noun: 'error' }), !!warnings && pluralize({ count: warnings, noun: 'warning' }))
}

// A generation leaves its outcome to the reader. Another command sends its own `label`.
function failedResult(result: ResultPayload): StepLabel {
  const { label = 'Generation failed', failedPlugins } = result

  return { label, detail: problemCounts(result) ?? (failedPlugins ? `${pluralize({ count: failedPlugins, noun: 'plugin' })} failed` : undefined) }
}

function passedResult(result: ResultPayload): StepLabel {
  const { fileCount = 0, label = `Generated ${pluralize({ count: fileCount, noun: 'file' })}` } = result

  return { label, detail: problemCounts(result) }
}

// A step without a label here shows what the runner sent, or else its key.
function unknownStepLabel({ key, label = key, completed, total }: StepState, status: Step['status']): StepLabel {
  return { label: status === 'failed' ? `${label} failed` : label, detail: status === 'running' && total ? `${completed}/${total}` : undefined }
}

function diagnosticRows({ position, help, docsUrl }: DiagnosticPayload): StepLine['rows'] {
  const rows: NonNullable<StepLine['rows']> = []
  if (position) rows.push({ label: 'at', text: `${position.file}:${position.line}:${position.column}` })
  if (help) rows.push({ label: 'fix', text: help })
  if (docsUrl) rows.push({ label: 'docs', text: docsUrl })

  return rows.length ? rows : undefined
}

/**
 * A generation as the steps the terminal and Kubb Studio both show. Push each event as it arrives, then read `steps`.
 * A `kubb:start` starts over, so one timeline follows a watch run or several configs.
 */
class Timeline {
  #steps = new Map<StepKey, StepState>()
  #commandLines = new Map<string, { line: StepLine; step?: StepState }>()
  #openKey: StepKey | null = null
  #pluginCount = 0
  #startedPlugins = 0
  #runEnded = false
  #summary: ResultPayload | null = null
  // One handler per event the timeline reads. An event without one changes nothing.
  #handlers: { [TType in GenerationEventType]?: (event: TimelineEventOf<TType>) => void } = {
    'kubb:start': ({ data, timestamp }) => {
      this.#steps.clear()
      this.#commandLines.clear()
      this.#openKey = null
      this.#pluginCount = data.plugins ?? 0
      this.#startedPlugins = 0
      this.#runEnded = false
      this.#summary = null
      // A generation parses first. Another command opens its own steps.
      if (data.command === 'generate') this.#ensureStep({ key: 'parse', timestamp })
    },
    'kubb:step:start': ({ data, timestamp }) => {
      const { step, label, total } = data
      const state = this.#openStep({ key: step, timestamp })
      if (label !== undefined) state.label = label
      if (total !== undefined) state.total = total
    },
    'kubb:step:progress': ({ data, timestamp }) => {
      const { step, completed, total, items = [] } = data
      const state = this.#ensureStep({ key: step, timestamp })
      if (completed !== undefined) state.completed = completed
      if (total !== undefined) state.total = total
      for (const item of items) state.lines.push({ level: 'info', text: item, verbose: true, timestamp })
    },
    'kubb:step:end': ({ data, timestamp }) => {
      const { step } = data
      // Only the parse and files steps can end without a start event of their own.
      const state = step === 'parse' || step === 'files' ? this.#ensureStep({ key: step, timestamp }) : this.#steps.get(step)
      if (!state) return

      this.#readStepEnd({ state, ctx: data, timestamp })
      state.end ??= timestamp
      if (this.#openKey === step) this.#openKey = null
    },
    'kubb:action:start': ({ data, timestamp }) => {
      const { id, kind, step: stepKey = 'plugins', command = '', name, args } = data
      if (kind === 'plugin') {
        // The step keeps a total it was given when that is the larger one.
        const plugins = this.#openStep({ key: stepKey, timestamp })
        plugins.total = Math.max(plugins.total, this.#pluginCount, ++this.#startedPlugins)

        return
      }

      const step = this.#openKey ? this.#steps.get(this.#openKey) : undefined
      const line: StepLine = { level: 'info', text: name ?? [command, ...(args ?? [])].join(' '), timestamp }

      if (step) this.#trackCommand({ step, line, command })
      if (id) this.#commandLines.set(id, { line, step })
      this.#addLine({ line })
    },
    'kubb:action:line': ({ data, timestamp }) => {
      if (this.#commandLines.has(data.id) || this.#openKey) this.#addLine({ line: { level: 'output', text: data.line, timestamp } })
    },
    'kubb:action:end': ({ data, timestamp }) => {
      const { id, kind, success, exitCode, error } = data
      if (kind === 'plugin') return this.#endPlugin({ ctx: data, timestamp })

      const command = id ? this.#commandLines.get(id) : undefined
      if (!command) return

      const { line, step } = command
      line.duration = timestamp - line.timestamp
      line.level = success ? 'success' : 'error'
      if (success) return

      line.verbose = undefined
      line.detail = exitCode === undefined ? error?.message : `exit code ${exitCode}`
      step?.failedNames.push(line.text)
    },
    'kubb:message': ({ data, timestamp }) => {
      const { level, message, info, details = [] } = data
      // A format, lint, or commands step and its commands already say that they finished.
      if (level === 'success' && (this.#openKey === 'format' || this.#openKey === 'lint' || this.#openKey === 'commands')) return
      // An error shows without its `info`, which the terminal prints with the problem itself.
      const line: StepLine = level === 'error' ? { level, text: message, timestamp } : { level, text: message, detail: info, timestamp }
      if (level === 'error' || level === 'warn') line.isProblem = true

      this.#addLine({ line })
      for (const text of details) this.#addLine({ line: { level: 'info', text, timestamp } })
    },
    'kubb:diagnostic': ({ data, timestamp }) => {
      const { code, message, severity, plugin } = data
      const level = SEVERITY_LEVELS.get(severity) ?? 'info'
      const rows = diagnosticRows(data)
      const text = plugin ? `${plugin}: ${message}` : message

      this.#addLine({ line: { level, text, detail: code, isProblem: true, timestamp, ...(rows && { rows }) }, plugin })
    },
    'kubb:result': ({ data, timestamp }) => {
      this.#summary = data
      this.#runEnded = true
      this.#ensureStep({ key: 'result', timestamp }).end = timestamp
    },
  }

  constructor(events: ReadonlyArray<TimelineEvent> = []) {
    for (const event of events) this.push(event)
  }

  /**
   * The step that takes a line about no step in particular, or `null` between steps.
   */
  get openStepKey(): StepKey | null {
    return this.#openKey
  }

  /**
   * The steps so far, in the order they started, with the result last.
   */
  get steps(): Array<Step> {
    const result = this.#steps.get('result')
    const states = [...this.#steps.values()].filter((state) => state.key !== 'result')

    return [...states, ...(result ? [result] : [])].flatMap((state) => this.#toStep(state) ?? [])
  }

  push(event: TimelineEvent): void {
    // An older runner can end a generation without a summary, when a listener failed. The run still ended.
    if (event.type === 'kubb:generation:end') {
      this.#runEnded = true
      this.#ensureStep({ key: 'result', timestamp: event.timestamp })
    }

    const upgraded = upgradeEvent(event)
    if (!upgraded) return

    const handle = this.#handlers[upgraded.type as GenerationEventType] as ((event: unknown) => void) | undefined
    handle?.(upgraded)
  }

  #ensureStep({ key, timestamp }: { key: StepKey; timestamp: number }): StepState {
    const existing = this.#steps.get(key)
    if (existing) return existing

    const state: StepState = { key, start: timestamp, lines: [], total: 0, completed: 0, failedNames: [] }
    this.#steps.set(key, state)

    return state
  }

  #openStep({ key, timestamp }: { key: StepKey; timestamp: number }): StepState {
    this.#openKey = key

    return this.#ensureStep({ key, timestamp })
  }

  // What a step's end event says about it: what the parse step read, and how many files the files step wrote.
  #readStepEnd({ state, ctx, timestamp }: { state: StepState; ctx: StepEndPayload; timestamp: number }): void {
    const { adapter, nodeCounts, title, input, total, unchanged } = ctx
    if (adapter) {
      const counts = nodeCounts && [pluralize({ count: nodeCounts.schemas, noun: 'schema' }), pluralize({ count: nodeCounts.operations, noun: 'operation' })]
      state.detail = joinDetail(title, ...(counts ?? []))
      state.lines.push({ level: 'info', text: joinDetail(input, `adapter ${adapter.name}`)!, verbose: true, timestamp })
    }
    if (total !== undefined) state.completed = total - (unchanged ?? 0)
    if (unchanged) state.detail = `${unchanged} unchanged`
  }

  #endPlugin({ ctx, timestamp }: { ctx: ActionEndPayload; timestamp: number }): void {
    const { step = 'plugins', name = '', duration = 0, success } = ctx
    const plugins = this.#ensureStep({ key: step, timestamp })
    plugins.completed++
    if (!success) plugins.failedNames.push(name)
    plugins.lines.push({ level: success ? 'success' : 'error', text: name, duration: Math.round(duration), timestamp })
    // Lines after the last plugin belong to the result.
    if (plugins.completed < plugins.total) return

    plugins.end = timestamp
    if (this.#openKey === step) this.#openKey = null
  }

  // A format or lint heading names the tool, so its command line is extra detail there.
  #trackCommand({ step, line, command }: { step: StepState; line: StepLine; command: string }): void {
    step.total++
    if (step.key === 'commands') return

    line.verbose = true
    step.detail ??= command
  }

  // A line goes to the open step, to the plugins for a plugin's problem, or else to the result.
  #addLine({ line, plugin }: { line: StepLine; plugin?: string }): void {
    const key = this.#openKey ?? (plugin && this.#steps.has('plugins') ? 'plugins' : 'result')
    const state = this.#ensureStep({ key, timestamp: line.timestamp })
    state.lines.push(line)
    if (line.isProblem && (line.level === 'warn' || line.level === 'error') && state.problem !== 'error') state.problem = line.level
  }

  // Whether a step other than the result started after `key`.
  #hasLaterStep(key: StepKey): boolean {
    const keys = [...this.#steps.keys()].filter((started) => started !== 'result')

    return keys.indexOf(key) < keys.length - 1
  }

  // A step runs until its end event, a later step, or the end of the run.
  #statusOf({ key, end, problem, failedNames }: StepState): Step['status'] {
    if (end === undefined && !this.#runEnded && !this.#hasLaterStep(key)) return 'running'
    if (problem === 'error' || failedNames.length || end === undefined) return 'failed'

    return problem === 'warn' ? 'warning' : 'done'
  }

  #toStep(state: StepState): Step | undefined {
    const { key, start, end, lines } = state
    if (key === 'result') return this.#toResultStep(state)
    // A run without an adapter goes straight to its plugins, so it parsed nothing.
    if (key === 'parse' && end === undefined && this.#hasLaterStep(key)) return undefined

    const status = this.#statusOf(state)
    const toLabel = Object.hasOwn(STEP_LABELS, key) ? (STEP_LABELS as StepLabels)[key]! : unknownStepLabel
    const { label, detail = state.detail } = toLabel(state, status)

    return { key, status, label, detail, duration: end === undefined ? undefined : end - start, lines }
  }

  #toResultStep({ key, lines, problem }: StepState): Step {
    const summary = this.#summary
    if (!summary) return { key, status: 'running', label: 'Finishing', lines }

    const { status, duration, warnings, details = [] } = summary
    const timestamp = lines.at(-1)?.timestamp ?? 0
    const step = { key, duration, lines: [...lines, ...details.map((text) => ({ level: 'info' as const, text, timestamp }))] }
    if (status === 'failed') return { ...step, status: 'failed', ...failedResult(summary) }

    // A status other than success, such as a canceled or a planned run, reads as a warning.
    const hasWarning = status !== 'success' || !!warnings || problem === 'warn'

    return { ...step, status: hasWarning ? 'warning' : 'done', ...passedResult(summary) }
  }
}

export type { Timeline }

/**
 * Creates a timeline, optionally from the events a run already sent.
 *
 * @example
 * ```ts
 * const timeline = createTimeline()
 * stream.on('event', (event) => timeline.push(event))
 * timeline.steps // [{ key: 'parse', status: 'done', label: 'Parsed spec', … }, …]
 * ```
 */
export function createTimeline(events?: ReadonlyArray<TimelineEvent>): Timeline {
  return new Timeline(events)
}
