import type { GenerationEventPayloads, GenerationEventType } from './generationEvents.ts'

/** The steps of one generation, in the order they run. */
export type StepKey = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | 'result'

/**
 * One line under a step. `detail` is a short note after the text, such as a problem's code or `exit code 2`, and
 * `rows` are the labeled rows of a problem.
 */
export type StepLine = {
  level: 'info' | 'success' | 'warn' | 'error' | 'output'
  text: string
  detail?: string
  /** Milliseconds the line's work took, such as one plugin or one command. */
  duration?: number
  /** The terminal shows the line only with `--verbose`. */
  verbose?: boolean
  /** Set on a warning, an error, or a coded problem, which the terminal prints itself with a code frame. */
  problem?: true
  rows?: Array<{ label: 'at' | 'fix' | 'docs'; text: string }>
  timestamp: number
}

/** One step as the terminal and Kubb Studio show it: a heading, an optional detail, how long it took, and its lines. */
export type Step = {
  key: StepKey
  status: 'running' | 'done' | 'warning' | 'failed'
  label: string
  detail?: string
  duration?: number
  lines: Array<StepLine>
}

type EventOf<Type extends GenerationEventType> = { type: Type; data: GenerationEventPayloads[Type]; timestamp: number }

/** What the events say about one step so far. */
type StepState = {
  key: StepKey
  start: number
  end?: number
  lines: Array<StepLine>
  /** The worst problem reported while the step was open. */
  problem?: 'warn' | 'error'
  /** How many plugins, files, or commands the step has, and how many finished. */
  total: number
  done: number
  /** The plugins or commands that failed. */
  failed: Array<string>
  detail?: string
}

const ORDER: ReadonlyArray<StepKey> = ['parse', 'plugins', 'files', 'format', 'lint', 'commands', 'result']

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const join = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' · ') || undefined

/** `Formatting`, `Formatting failed`, or `Formatted`. */
const word = (status: Step['status'], running: string, done: string) => (status === 'running' ? running : status === 'failed' ? `${running} failed` : done)

/** The heading of each step but the result, from its state and status. A returned `detail` replaces the step's own. */
const LABELS: { [Key in Exclude<StepKey, 'result'>]: (state: StepState, status: Step['status']) => { label: string; detail?: string } } = {
  parse: (_state, status) => ({ label: word(status, 'Parsing spec', 'Parsed spec') }),
  plugins: ({ done, total, failed }, status) => {
    if (status === 'running') return { label: 'Running plugins', detail: `${done}/${total}` }
    if (failed.length) return { label: `${failed.length} of ${plural(total, 'plugin')} failed`, detail: failed.join(', ') }
    return { label: `Ran ${plural(done, 'plugin')}` }
  },
  files: ({ done, total }, status) =>
    status === 'running' ? { label: 'Writing files', detail: `${done}/${total}` } : { label: word(status, 'Writing files', `Wrote ${plural(done, 'file')}`) },
  format: (_state, status) => ({ label: word(status, 'Formatting', 'Formatted') }),
  lint: (_state, status) => ({ label: word(status, 'Linting', 'Linted') }),
  commands: ({ total, failed }, status) => {
    if (status === 'running') return { label: 'Running post-generate commands' }
    if (status !== 'failed') return { label: `Ran ${plural(total, 'post-generate command')}` }
    return { label: total > 1 ? `${failed.length || 1} of ${plural(total, 'post-generate command')} failed` : 'Post-generate command failed' }
  },
}

/** The labeled rows under a coded problem: where it sits, the fix, and the docs page. */
function problemRows({ position, help, docsUrl }: GenerationEventPayloads['kubb:diagnostic'][0]): StepLine['rows'] {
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
export class Timeline {
  #steps = new Map<StepKey, StepState>()
  #commands = new Map<string, { line: StepLine; step?: StepState }>()
  #open: StepKey | undefined
  #plugins = 0
  #started = 0
  #ended = false
  #summary: GenerationEventPayloads['kubb:generation:summary'][0] | undefined

  constructor(events: ReadonlyArray<{ type: GenerationEventType; data: unknown; timestamp: number }> = []) {
    for (const event of events) this.push(event)
  }

  /** The step that takes a line about no step in particular, or `undefined` between steps. */
  get openStep(): StepKey | undefined {
    return this.#open
  }

  /** The steps so far, in the order they run. */
  get steps(): Array<Step> {
    return ORDER.flatMap((key) => {
      const state = this.#steps.get(key)
      const step = state && this.#describe(state)
      return step ? [step] : []
    })
  }

  push(event: { type: GenerationEventType; data: unknown; timestamp: number }): void {
    const handle = this.#on[event.type] as ((event: unknown) => void) | undefined
    handle?.(event)
  }

  // One handler per event the timeline reads. An event without one changes nothing.
  #on: { [Type in GenerationEventType]?: (event: EventOf<Type>) => void } = {
    'kubb:generation:start': ({ data, timestamp }) => {
      this.#steps.clear()
      this.#commands.clear()
      this.#open = undefined
      this.#plugins = data[0].plugins
      this.#started = 0
      this.#ended = false
      this.#summary = undefined
      this.#step('parse', timestamp)
    },
    'kubb:build:start': ({ data, timestamp }) => {
      const { adapter, nodeCounts, title, input } = data[0]
      const parse = this.#step('parse', timestamp)
      parse.end = timestamp
      parse.detail = join(title, nodeCounts && plural(nodeCounts.schemas, 'schema'), nodeCounts && plural(nodeCounts.operations, 'operation'))
      parse.lines.push({ level: 'info', text: join(input, `adapter ${adapter.name}`)!, verbose: true, timestamp })
    },
    'kubb:plugin:start': ({ timestamp }) => {
      this.#begin('plugins', timestamp).total = Math.max(this.#plugins, ++this.#started)
    },
    'kubb:plugin:end': ({ data, timestamp }) => {
      const { plugin, duration, success } = data[0]
      const plugins = this.#step('plugins', timestamp)
      plugins.done++
      if (!success) plugins.failed.push(plugin.name)
      plugins.lines.push({ level: success ? 'success' : 'error', text: plugin.name, duration: Math.round(duration), timestamp })
      // Lines after the last plugin belong to the result.
      if (plugins.done >= plugins.total) this.#finish(timestamp)
    },
    'kubb:files:processing:start': ({ data, timestamp }) => {
      this.#begin('files', timestamp).total = data[0].total
    },
    'kubb:files:processing:update': ({ data, timestamp }) => {
      const files = this.#step('files', timestamp)
      for (const file of data[0].files) {
        files.done = file.processed
        files.lines.push({ level: 'info', text: file.file, verbose: true, timestamp })
      }
    },
    'kubb:files:processing:end': ({ data, timestamp }) => {
      const { total, unchanged } = data[0]
      const files = this.#step('files', timestamp)
      files.done = total - (unchanged ?? 0)
      if (unchanged) files.detail = `${unchanged} unchanged`
      this.#finish(timestamp)
    },
    'kubb:format:start': ({ timestamp }) => void this.#begin('format', timestamp),
    'kubb:lint:start': ({ timestamp }) => void this.#begin('lint', timestamp),
    'kubb:commands:start': ({ timestamp }) => void this.#begin('commands', timestamp),
    'kubb:format:end': ({ timestamp }) => this.#finish(timestamp),
    'kubb:lint:end': ({ timestamp }) => this.#finish(timestamp),
    'kubb:commands:end': ({ timestamp }) => this.#finish(timestamp),
    'kubb:command:start': ({ data, timestamp }) => {
      const { id, command, name, args } = data[0]
      const step = this.#open ? this.#steps.get(this.#open) : undefined
      // A format or lint heading names the tool, so its command line is extra detail.
      const tool = step && step.key !== 'commands'
      const line: StepLine = { level: 'info', text: name ?? [command, ...(args ?? [])].join(' '), verbose: tool || undefined, timestamp }
      if (step) step.total++
      if (tool) step.detail ??= command
      if (id) this.#commands.set(id, { line, step })
      this.#line(line)
    },
    'kubb:command:line': ({ data, timestamp }) => {
      if (this.#commands.has(data[0].id) || this.#open) this.#line({ level: 'output', text: data[0].line, timestamp })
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
    'kubb:info': ({ data, timestamp }) => this.#line({ level: 'info', text: data[0].message, detail: data[0].info, timestamp }),
    'kubb:success': ({ data, timestamp }) => {
      // A format, lint, or commands step and its commands already say that they finished.
      if (this.#open === 'format' || this.#open === 'lint' || this.#open === 'commands') return
      this.#line({ level: 'success', text: data[0].message, detail: data[0].info, timestamp })
    },
    'kubb:warn': ({ data, timestamp }) => this.#line({ level: 'warn', text: data[0].message, detail: data[0].info, problem: true, timestamp }),
    'kubb:error': ({ data, timestamp }) => this.#line({ level: 'error', text: data[0].message, problem: true, timestamp }),
    'kubb:diagnostic': ({ data, timestamp }) => {
      const { code, message, severity, plugin } = data[0]
      const level = severity === 'error' ? 'error' : severity === 'warning' ? 'warn' : 'info'
      const rows = problemRows(data[0])
      this.#line({ level, text: plugin ? `${plugin}: ${message}` : message, detail: code, problem: true, timestamp, ...(rows && { rows }) }, plugin)
    },
    'kubb:generation:summary': ({ data, timestamp }) => {
      this.#summary = data[0]
      this.#end(timestamp)
    },
    'kubb:generation:end': ({ timestamp }) => this.#end(timestamp),
  }

  #step(key: StepKey, timestamp: number): StepState {
    let state = this.#steps.get(key)
    if (!state) {
      state = { key, start: timestamp, lines: [], total: 0, done: 0, failed: [] }
      this.#steps.set(key, state)
    }
    return state
  }

  #begin(key: StepKey, timestamp: number): StepState {
    this.#open = key
    return this.#step(key, timestamp)
  }

  #finish(timestamp: number): void {
    const state = this.#open && this.#steps.get(this.#open)
    if (state) state.end = timestamp
    this.#open = undefined
  }

  #end(timestamp: number): void {
    this.#ended = true
    this.#step('result', timestamp).end = timestamp
  }

  /** Adds a line to the open step, to the plugins for a plugin's problem, or else to the result. */
  #line(line: StepLine, plugin?: string): void {
    const key = this.#open ?? (plugin && this.#steps.has('plugins') ? 'plugins' : 'result')
    const state = this.#step(key, line.timestamp)
    state.lines.push(line)
    if (line.problem && (line.level === 'warn' || line.level === 'error') && state.problem !== 'error') state.problem = line.level
  }

  /** Whether a step after `key`, other than the result, has started. */
  #passed(key: StepKey): boolean {
    return ORDER.slice(ORDER.indexOf(key) + 1).some((later) => later !== 'result' && this.#steps.has(later))
  }

  /** A step runs until its end event, a later step, or the end of the run. */
  #status({ key, end, problem, failed }: StepState): Step['status'] {
    if (end === undefined && !this.#ended && !this.#passed(key)) return 'running'
    if (problem === 'error' || failed.length || end === undefined) return 'failed'
    return problem === 'warn' ? 'warning' : 'done'
  }

  #describe(state: StepState): Step | undefined {
    const { key, start, end, lines } = state
    if (key === 'result') return this.#result(state)
    // A run without an adapter goes straight to its plugins, so it parsed nothing.
    if (key === 'parse' && end === undefined && this.#passed(key)) return undefined
    const status = this.#status(state)
    const { label, detail = state.detail } = LABELS[key](state, status)
    return { key, status, label, detail, duration: end === undefined ? undefined : end - start, lines }
  }

  #result({ key, lines, problem }: StepState): Step {
    const summary = this.#summary
    if (!summary) return { key, status: 'running', label: 'Finishing', lines }
    const { status, fileCount, duration, errors, warnings, failedPlugins } = summary
    const problems = join(!!errors && plural(errors, 'error'), !!warnings && plural(warnings, 'warning'))
    if (status === 'failed') {
      const detail = problems ?? (failedPlugins ? `${plural(failedPlugins, 'plugin')} failed` : undefined)
      return { key, status: 'failed', label: 'Generation failed', detail, duration, lines }
    }
    return {
      key,
      status: warnings || problem === 'warn' ? 'warning' : 'done',
      label: `Generated ${plural(fileCount, 'file')}`,
      detail: problems,
      duration,
      lines,
    }
  }
}

/**
 * Creates a {@link Timeline}, optionally from the events a run already sent.
 *
 * @example
 * ```ts
 * const timeline = createTimeline()
 * stream.on('event', (event) => timeline.push(event))
 * timeline.steps // [{ key: 'parse', status: 'done', label: 'Parsed spec', … }, …]
 * ```
 */
export function createTimeline(events?: ReadonlyArray<{ type: GenerationEventType; data: unknown; timestamp: number }>): Timeline {
  return new Timeline(events)
}
