import type { GenerationEventPayloads, GenerationEventType } from './generationEvents.ts'

/**
 * The steps of one generation, in the order they run.
 */
export type StepKey = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | 'result'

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
  problem?: true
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
 * An event the timeline reads: a generation event as the Kubb Studio stream sends it, with when it happened.
 */
export type TimelineEvent = { type: GenerationEventType; data: unknown; timestamp: number }

type TimelineEventOf<TType extends GenerationEventType> = { type: TType; data: GenerationEventPayloads[TType]; timestamp: number }

type Diagnostic = GenerationEventPayloads['kubb:diagnostic'][0]

// What the events say about one step so far. `problem` is the worst one reported while the step was open, and
// `total`, `done`, and `failed` count its plugins, files, or commands.
type StepState = {
  key: StepKey
  start: number
  end?: number
  lines: Array<StepLine>
  problem?: 'warn' | 'error'
  total: number
  done: number
  failed: Array<string>
  detail?: string
}

type StepLabel = { label: string; detail?: string }

type StepLabels = { [TKey in Exclude<StepKey, 'result'>]: (state: StepState, status: Step['status']) => StepLabel }

const STEP_ORDER = ['parse', 'plugins', 'files', 'format', 'lint', 'commands', 'result'] as const satisfies ReadonlyArray<StepKey>

const SEVERITY_LEVELS = new Map<string, StepLine['level']>([
  ['error', 'error'],
  ['warning', 'warn'],
])

function plural({ count, noun }: { count: number; noun: string }): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function joinDetail(...parts: Array<string | false | undefined>): string | undefined {
  return parts.filter(Boolean).join(' · ') || undefined
}

// `Formatting`, `Formatting failed`, or `Formatted`.
function statusVerb({ status, running, done }: { status: Step['status']; running: string; done: string }): string {
  if (status === 'running') return running
  if (status === 'failed') return `${running} failed`

  return done
}

// A returned `detail` replaces the step's own.
const STEP_LABELS = {
  parse: (_state, status) => ({ label: statusVerb({ status, running: 'Parsing spec', done: 'Parsed spec' }) }),
  plugins: ({ done, total, failed }, status) => {
    if (status === 'running') return { label: 'Running plugins', detail: `${done}/${total}` }
    if (failed.length) return { label: `${failed.length} of ${plural({ count: total, noun: 'plugin' })} failed`, detail: failed.join(', ') }

    return { label: `Ran ${plural({ count: done, noun: 'plugin' })}` }
  },
  files: ({ done, total }, status) => {
    if (status === 'running') return { label: 'Writing files', detail: `${done}/${total}` }

    return { label: statusVerb({ status, running: 'Writing files', done: `Wrote ${plural({ count: done, noun: 'file' })}` }) }
  },
  format: (_state, status) => ({ label: statusVerb({ status, running: 'Formatting', done: 'Formatted' }) }),
  lint: (_state, status) => ({ label: statusVerb({ status, running: 'Linting', done: 'Linted' }) }),
  commands: ({ total, failed }, status) => {
    const commands = plural({ count: total, noun: 'post-generate command' })
    if (status === 'running') return { label: 'Running post-generate commands' }
    if (status !== 'failed') return { label: `Ran ${commands}` }
    if (total > 1) return { label: `${failed.length || 1} of ${commands} failed` }

    return { label: 'Post-generate command failed' }
  },
} as const satisfies StepLabels

function diagnosticRows({ position, help, docsUrl }: Diagnostic): StepLine['rows'] {
  const rows: NonNullable<StepLine['rows']> = []
  if (position) rows.push({ label: 'at', text: `${position.file}:${position.line}:${position.column}` })
  if (help) rows.push({ label: 'fix', text: help })
  if (docsUrl) rows.push({ label: 'docs', text: docsUrl })

  return rows.length ? rows : undefined
}

/**
 * A generation as the steps the terminal and Kubb Studio both show. Push each event as it arrives, then read `steps`.
 * A `kubb:generation:start` starts over, so one timeline follows a watch run or several configs.
 */
class Timeline {
  #steps = new Map<StepKey, StepState>()
  #commands = new Map<string, { line: StepLine; step?: StepState }>()
  #open: StepKey | null = null
  #plugins = 0
  #started = 0
  #ended = false
  #summary: GenerationEventPayloads['kubb:generation:summary'][0] | null = null
  // One handler per event the timeline reads. An event without one changes nothing.
  #handlers: { [TType in GenerationEventType]?: (event: TimelineEventOf<TType>) => void } = {
    'kubb:generation:start': ({ data, timestamp }) => {
      this.#steps.clear()
      this.#commands.clear()
      this.#open = null
      this.#plugins = data[0].plugins
      this.#started = 0
      this.#ended = false
      this.#summary = null
      this.#ensureStep({ key: 'parse', timestamp })
    },
    'kubb:build:start': ({ data, timestamp }) => {
      const { adapter, nodeCounts, title, input } = data[0]
      const parse = this.#ensureStep({ key: 'parse', timestamp })
      const counts = nodeCounts && [plural({ count: nodeCounts.schemas, noun: 'schema' }), plural({ count: nodeCounts.operations, noun: 'operation' })]

      parse.end = timestamp
      parse.detail = joinDetail(title, ...(counts ?? []))
      parse.lines.push({ level: 'info', text: joinDetail(input, `adapter ${adapter.name}`)!, verbose: true, timestamp })
    },
    'kubb:plugin:start': ({ timestamp }) => {
      this.#openStep({ key: 'plugins', timestamp }).total = Math.max(this.#plugins, ++this.#started)
    },
    'kubb:plugin:end': ({ data, timestamp }) => {
      const { plugin, duration, success } = data[0]
      const plugins = this.#ensureStep({ key: 'plugins', timestamp })
      plugins.done++
      if (!success) plugins.failed.push(plugin.name)
      plugins.lines.push({ level: success ? 'success' : 'error', text: plugin.name, duration: Math.round(duration), timestamp })
      // Lines after the last plugin belong to the result.
      if (plugins.done >= plugins.total) this.#closeStep(timestamp)
    },
    'kubb:files:processing:start': ({ data, timestamp }) => {
      this.#openStep({ key: 'files', timestamp }).total = data[0].total
    },
    'kubb:files:processing:update': ({ data, timestamp }) => {
      const files = this.#ensureStep({ key: 'files', timestamp })
      for (const file of data[0].files) {
        files.done = file.processed
        files.lines.push({ level: 'info', text: file.file, verbose: true, timestamp })
      }
    },
    'kubb:files:processing:end': ({ data, timestamp }) => {
      const { total, unchanged } = data[0]
      const files = this.#ensureStep({ key: 'files', timestamp })
      files.done = total - (unchanged ?? 0)
      if (unchanged) files.detail = `${unchanged} unchanged`
      this.#closeStep(timestamp)
    },
    'kubb:format:start': ({ timestamp }) => void this.#openStep({ key: 'format', timestamp }),
    'kubb:lint:start': ({ timestamp }) => void this.#openStep({ key: 'lint', timestamp }),
    'kubb:commands:start': ({ timestamp }) => void this.#openStep({ key: 'commands', timestamp }),
    'kubb:format:end': ({ timestamp }) => this.#closeStep(timestamp),
    'kubb:lint:end': ({ timestamp }) => this.#closeStep(timestamp),
    'kubb:commands:end': ({ timestamp }) => this.#closeStep(timestamp),
    'kubb:command:start': ({ data, timestamp }) => {
      const { id, command, name, args } = data[0]
      const step = this.#open ? this.#steps.get(this.#open) : undefined
      const line: StepLine = { level: 'info', text: name ?? [command, ...(args ?? [])].join(' '), timestamp }

      if (step) this.#countCommand({ step, line, command })
      if (id) this.#commands.set(id, { line, step })
      this.#addLine({ line })
    },
    'kubb:command:line': ({ data, timestamp }) => {
      if (this.#commands.has(data[0].id) || this.#open) this.#addLine({ line: { level: 'output', text: data[0].line, timestamp } })
    },
    'kubb:command:end': ({ data, timestamp }) => {
      const { id, success, exitCode, error } = data[0]
      const command = id ? this.#commands.get(id) : undefined
      if (!command) return

      const { line, step } = command
      line.duration = timestamp - line.timestamp
      line.level = success ? 'success' : 'error'
      if (success) return

      line.verbose = undefined
      line.detail = exitCode === undefined ? error?.message : `exit code ${exitCode}`
      step?.failed.push(line.text)
    },
    'kubb:info': ({ data, timestamp }) => this.#addLine({ line: { level: 'info', text: data[0].message, detail: data[0].info, timestamp } }),
    'kubb:success': ({ data, timestamp }) => {
      // A format, lint, or commands step and its commands already say that they finished.
      if (this.#open === 'format' || this.#open === 'lint' || this.#open === 'commands') return

      this.#addLine({ line: { level: 'success', text: data[0].message, detail: data[0].info, timestamp } })
    },
    'kubb:warn': ({ data, timestamp }) => this.#addLine({ line: { level: 'warn', text: data[0].message, detail: data[0].info, problem: true, timestamp } }),
    'kubb:error': ({ data, timestamp }) => this.#addLine({ line: { level: 'error', text: data[0].message, problem: true, timestamp } }),
    'kubb:diagnostic': ({ data, timestamp }) => {
      const { code, message, severity, plugin } = data[0]
      const level = SEVERITY_LEVELS.get(severity) ?? 'info'
      const rows = diagnosticRows(data[0])
      const text = plugin ? `${plugin}: ${message}` : message

      this.#addLine({ line: { level, text, detail: code, problem: true, timestamp, ...(rows && { rows }) }, plugin })
    },
    'kubb:generation:summary': ({ data, timestamp }) => {
      this.#summary = data[0]
      this.#endRun(timestamp)
    },
    'kubb:generation:end': ({ timestamp }) => this.#endRun(timestamp),
  }

  constructor(events: ReadonlyArray<TimelineEvent> = []) {
    for (const event of events) this.push(event)
  }

  /**
   * The step that takes a line about no step in particular, or `null` between steps.
   */
  get openStep(): StepKey | null {
    return this.#open
  }

  /**
   * The steps so far, in the order they run.
   */
  get steps(): Array<Step> {
    return STEP_ORDER.flatMap((key) => {
      const state = this.#steps.get(key)
      const step = state && this.#toStep(state)

      return step ? [step] : []
    })
  }

  push(event: TimelineEvent): void {
    const handle = this.#handlers[event.type] as ((event: unknown) => void) | undefined
    handle?.(event)
  }

  #ensureStep({ key, timestamp }: { key: StepKey; timestamp: number }): StepState {
    const existing = this.#steps.get(key)
    if (existing) return existing

    const state: StepState = { key, start: timestamp, lines: [], total: 0, done: 0, failed: [] }
    this.#steps.set(key, state)

    return state
  }

  #openStep({ key, timestamp }: { key: StepKey; timestamp: number }): StepState {
    this.#open = key

    return this.#ensureStep({ key, timestamp })
  }

  #closeStep(timestamp: number): void {
    const state = this.#open && this.#steps.get(this.#open)
    if (state) state.end = timestamp
    this.#open = null
  }

  #endRun(timestamp: number): void {
    this.#ended = true
    this.#ensureStep({ key: 'result', timestamp }).end = timestamp
  }

  // A format or lint heading names the tool, so its command line is extra detail there.
  #countCommand({ step, line, command }: { step: StepState; line: StepLine; command: string }): void {
    step.total++
    if (step.key === 'commands') return

    line.verbose = true
    step.detail ??= command
  }

  // A line goes to the open step, to the plugins for a plugin's problem, or else to the result.
  #addLine({ line, plugin }: { line: StepLine; plugin?: string }): void {
    const key = this.#open ?? (plugin && this.#steps.has('plugins') ? 'plugins' : 'result')
    const state = this.#ensureStep({ key, timestamp: line.timestamp })
    state.lines.push(line)
    if (line.problem && (line.level === 'warn' || line.level === 'error') && state.problem !== 'error') state.problem = line.level
  }

  // Whether a step after `key`, other than the result, has started.
  #hasPassed(key: StepKey): boolean {
    return STEP_ORDER.slice(STEP_ORDER.indexOf(key) + 1).some((later) => later !== 'result' && this.#steps.has(later))
  }

  // A step runs until its end event, a later step, or the end of the run.
  #statusOf({ key, end, problem, failed }: StepState): Step['status'] {
    if (end === undefined && !this.#ended && !this.#hasPassed(key)) return 'running'
    if (problem === 'error' || failed.length || end === undefined) return 'failed'

    return problem === 'warn' ? 'warning' : 'done'
  }

  #toStep(state: StepState): Step | undefined {
    const { key, start, end, lines } = state
    if (key === 'result') return this.#toResultStep(state)
    // A run without an adapter goes straight to its plugins, so it parsed nothing.
    if (key === 'parse' && end === undefined && this.#hasPassed(key)) return undefined

    const status = this.#statusOf(state)
    const labels: StepLabels = STEP_LABELS
    const { label, detail = state.detail } = labels[key](state, status)

    return { key, status, label, detail, duration: end === undefined ? undefined : end - start, lines }
  }

  #toResultStep({ key, lines, problem }: StepState): Step {
    const summary = this.#summary
    if (!summary) return { key, status: 'running', label: 'Finishing', lines }

    const { status, fileCount, duration, errors, warnings, failedPlugins } = summary
    const problems = joinDetail(!!errors && plural({ count: errors, noun: 'error' }), !!warnings && plural({ count: warnings, noun: 'warning' }))
    if (status === 'failed') {
      const detail = problems ?? (failedPlugins ? `${plural({ count: failedPlugins, noun: 'plugin' })} failed` : undefined)

      return { key, status: 'failed', label: 'Generation failed', detail, duration, lines }
    }

    return {
      key,
      status: warnings || problem === 'warn' ? 'warning' : 'done',
      label: `Generated ${plural({ count: fileCount, noun: 'file' })}`,
      detail: problems,
      duration,
      lines,
    }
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
