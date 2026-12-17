import type { GenerationEvent } from './generationEvents.ts'

/**
 * The steps of one generation, in the order they run. A step that did not run is left out of the log.
 */
export const RunStepKey = {
  PARSE: 'parse',
  PLUGINS: 'plugins',
  FILES: 'files',
  FORMAT: 'format',
  LINT: 'lint',
  COMMANDS: 'commands',
  RESULT: 'result',
} as const

export type RunStepKey = (typeof RunStepKey)[keyof typeof RunStepKey]

/**
 * Where one step of a run stands.
 */
export const RunStepStatus = {
  RUNNING: 'running',
  DONE: 'done',
  WARNING: 'warning',
  FAILED: 'failed',
} as const

export type RunStepStatus = (typeof RunStepStatus)[keyof typeof RunStepStatus]

/**
 * One line under a step. `detail` is a short note after the text, such as a problem's code or `exit code 2`, and
 * `rows` are the labeled rows of a problem: `at`, `fix`, and `docs`.
 */
export type RunLogLine = {
  level: 'info' | 'success' | 'warn' | 'error' | 'output'
  text: string
  detail?: string
  /** Milliseconds the line's work took, such as one plugin or one command. */
  duration?: number
  /** Whether the terminal holds the line back without `--verbose`. Kubb Studio keeps it behind the step's fold. */
  verbose?: boolean
  rows?: Array<{ label: 'at' | 'fix' | 'docs'; text: string }>
  /** Set on a warning, an error, or a coded problem. The terminal prints those itself, with a code frame. */
  problem?: true
  timestamp: number
}

/**
 * One step of a run as both the terminal and Kubb Studio show it: a heading, an optional detail, how long it took, and
 * its lines.
 */
export type RunStep = {
  key: RunStepKey
  status: RunStepStatus
  /** The heading: an action while the step runs (`Running plugins`), the past tense once it is done (`Ran 3 plugins`). */
  label: string
  detail?: string
  /** Milliseconds from the step's first event to its last, once it is done. */
  duration?: number
  lines: Array<RunLogLine>
}

/** What the run log reads of an event: its type, payload, and time. A {@link GenerationEvent} fits. */
export type RunLogEvent = Pick<GenerationEvent, 'type' | 'data' | 'timestamp'>

export type RunLogOptions = {
  /** The run keeps its files in memory, as a dry run does, so the write step says `Generated` and not `Wrote`. */
  inMemory?: boolean
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const join = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' · ') || undefined

const PASSES = {
  [RunStepKey.FORMAT]: { running: 'Formatting', done: 'Formatted', failed: 'Formatting failed', skipped: 'Formatting skipped' },
  [RunStepKey.LINT]: { running: 'Linting', done: 'Linted', failed: 'Linting failed', skipped: 'Linting skipped' },
} as const

type PassKey = keyof typeof PASSES

const OPENERS: Partial<Record<GenerationEvent['type'], RunStepKey>> = {
  'kubb:plugin:start': RunStepKey.PLUGINS,
  'kubb:files:processing:start': RunStepKey.FILES,
  'kubb:format:start': RunStepKey.FORMAT,
  'kubb:lint:start': RunStepKey.LINT,
  'kubb:commands:start': RunStepKey.COMMANDS,
}

const CLOSERS = new Set<GenerationEvent['type']>(['kubb:files:processing:end', 'kubb:format:end', 'kubb:lint:end', 'kubb:commands:end'])

type Command = { line: RunLogLine; start: number; failed?: boolean }

type State = {
  start: number
  parse?: { end: number; title?: string; counts?: { schemas: number; operations: number }; input?: string; adapter: string }
  plugins: { total: number; start?: number; end?: number; started: number; failed: Array<string>; ended: number }
  files?: { start: number; end?: number; total: number; processed: number; unchanged?: number }
  passes: Partial<Record<PassKey | typeof RunStepKey.COMMANDS, { start: number; end?: number; tool?: string; detected?: boolean; commands: Array<Command> }>>
  summary?: Extract<GenerationEvent, { type: 'kubb:generation:summary' }>['data'][0]
  ended: boolean
  order: Array<RunStepKey>
  lines: Partial<Record<RunStepKey, Array<RunLogLine>>>
  flagged: Partial<Record<RunStepKey, 'warn' | 'error'>>
  open?: RunStepKey
}

/** A command as its line names it: its `name`, or the command line it runs. */
function commandLabel({ command, name, args }: { command: string; name?: string; args?: ReadonlyArray<string> }): string {
  return name ?? [command, ...(args ?? [])].join(' ')
}

type Collector = {
  state: State
  /** The commands that are running, by id. A command without an id cannot be matched to its end. */
  commands: Map<string, Command>
}

type EventOf<Type extends GenerationEvent['type']> = Extract<GenerationEvent, { type: Type }>

type Handlers = { [Type in GenerationEvent['type']]?: (collector: Collector, event: EventOf<Type>) => void }

function see({ state }: Collector, key: RunStepKey): void {
  if (!state.order.includes(key)) state.order.push(key)
}

function push(collector: Collector, key: RunStepKey, line: RunLogLine): void {
  see(collector, key)
  ;(collector.state.lines[key] ??= []).push(line)
}

function flag({ state }: Collector, key: RunStepKey, level: 'warn' | 'error'): void {
  if (state.flagged[key] !== 'error') state.flagged[key] = level
}

/** A line about no step in particular goes to the step that is open, or else to the result. */
function owner({ state }: Collector, plugin?: string): RunStepKey {
  if (state.open) return state.open
  return plugin && state.order.includes(RunStepKey.PLUGINS) ? RunStepKey.PLUGINS : RunStepKey.RESULT
}

/** The format, lint, or commands step that is open now. */
function openPass({ state }: Collector) {
  return state.open && state.open in state.passes ? state.passes[state.open as PassKey] : undefined
}

function startPass(collector: Collector, { timestamp }: RunLogEvent): void {
  const { state } = collector
  if (state.open) state.passes[state.open as PassKey] = { start: timestamp, commands: [] }
}

function endPass(collector: Collector, { timestamp }: RunLogEvent): void {
  const current = openPass(collector)
  if (current) current.end = timestamp
}

function endRun(collector: Collector): void {
  collector.state.ended = true
  see(collector, RunStepKey.RESULT)
}

/** The labeled rows under a coded problem. */
function problemRows({ position, help, docsUrl }: EventOf<'kubb:diagnostic'>['data'][0]): RunLogLine['rows'] {
  const rows: NonNullable<RunLogLine['rows']> = []
  if (position) rows.push({ label: 'at', text: `${position.file}:${position.line}:${position.column}` })
  if (help) rows.push({ label: 'fix', text: help })
  if (docsUrl) rows.push({ label: 'docs', text: docsUrl })
  return rows.length ? rows : undefined
}

const SEVERITY_LEVELS: Record<string, 'error' | 'warn' | undefined> = { error: 'error', warning: 'warn' }

const HANDLERS: Handlers = {
  'kubb:generation:start'(collector, { data, timestamp }) {
    collector.state.start = timestamp
    collector.state.plugins.total = data[0].plugins
    see(collector, RunStepKey.PARSE)
  },
  'kubb:build:start'(collector, { data, timestamp }) {
    const { adapter, nodeCounts, title, input } = data[0]
    collector.state.parse = { end: timestamp, title, counts: nodeCounts, input, adapter: adapter.name }
    push(collector, RunStepKey.PARSE, { level: 'info', text: join(input, `adapter ${adapter.name}`)!, verbose: true, timestamp })
  },
  'kubb:plugin:start'({ state }, { timestamp }) {
    state.plugins.start ??= timestamp
    state.plugins.started++
  },
  'kubb:plugin:end'(collector, { data, timestamp }) {
    const { plugin, duration, success } = data[0]
    const { plugins } = collector.state
    plugins.end = timestamp
    plugins.ended++
    // Later lines belong to the result, not to the plugins.
    if (plugins.ended >= Math.max(plugins.total, plugins.started)) collector.state.open = undefined
    if (!success) plugins.failed.push(plugin.name)
    push(collector, RunStepKey.PLUGINS, { level: success ? 'success' : 'error', text: plugin.name, duration: Math.round(duration), timestamp })
  },
  'kubb:files:processing:start'({ state }, { data, timestamp }) {
    state.files = { start: timestamp, total: data[0].total, processed: 0 }
  },
  'kubb:files:processing:update'(collector, { data, timestamp }) {
    const { files } = collector.state
    for (const file of data[0].files) {
      if (files) files.processed = file.processed
      push(collector, RunStepKey.FILES, { level: 'info', text: file.file, verbose: true, timestamp })
    }
  },
  'kubb:files:processing:end'({ state }, { data, timestamp }) {
    if (state.files) Object.assign(state.files, { end: timestamp, processed: data[0].total, unchanged: data[0].unchanged })
  },
  'kubb:format:start': startPass,
  'kubb:lint:start': startPass,
  'kubb:commands:start': startPass,
  'kubb:format:end': endPass,
  'kubb:lint:end': endPass,
  'kubb:commands:end': endPass,
  'kubb:command:start'(collector, { data, timestamp }) {
    const { state } = collector
    const current = openPass(collector)
    const entry: Command = { line: { level: 'info', text: commandLabel(data[0]), timestamp }, start: timestamp }
    if (data[0].id) collector.commands.set(data[0].id, entry)
    if (!current) {
      push(collector, owner(collector), entry.line)
      return
    }
    current.commands.push(entry)
    current.tool ??= data[0].command
    // The heading of a format or lint step names the tool, so its command line is extra detail.
    if (state.open !== RunStepKey.COMMANDS) entry.line.verbose = true
    push(collector, state.open!, entry.line)
  },
  'kubb:command:line'(collector, { data, timestamp }) {
    const { id, line } = data[0]
    if (collector.commands.has(id) || collector.state.open) push(collector, owner(collector), { level: 'output', text: line, timestamp })
  },
  'kubb:command:end'(collector, { data, timestamp }) {
    const { id, success, exitCode, error } = data[0]
    const entry = id ? collector.commands.get(id) : undefined
    if (!entry) return
    entry.failed = !success
    entry.line.duration = timestamp - entry.start
    if (success) {
      entry.line.level = 'success'
      return
    }
    Object.assign(entry.line, { level: 'error', verbose: undefined, detail: exitCode === undefined ? error?.message : `exit code ${exitCode}` })
    if (collector.state.open) flag(collector, collector.state.open, 'error')
  },
  'kubb:info'(collector, { data, timestamp }) {
    const { message, info } = data[0]
    const current = openPass(collector)
    // The heading of the step says which tool was found.
    if (current && collector.state.open !== RunStepKey.COMMANDS && /^Auto-detected /.test(message)) {
      current.detected = true
      return
    }
    push(collector, owner(collector), { level: 'info', text: message, detail: info, timestamp })
  },
  'kubb:success'(collector, { data, timestamp }) {
    // Inside a pass, the step and its commands already say that they finished.
    if (openPass(collector)) return
    const { message, info } = data[0]
    push(collector, owner(collector), { level: 'success', text: message, detail: info, timestamp })
  },
  'kubb:warn'(collector, { data, timestamp }) {
    const { message, info } = data[0]
    const key = owner(collector)
    flag(collector, key, 'warn')
    push(collector, key, { level: 'warn', text: message, detail: info, problem: true, timestamp })
  },
  'kubb:error'(collector, { data, timestamp }) {
    const key = owner(collector)
    flag(collector, key, 'error')
    push(collector, key, { level: 'error', text: data[0].message, problem: true, timestamp })
  },
  'kubb:diagnostic'(collector, { data, timestamp }) {
    const { code, message, severity, plugin } = data[0]
    const level = SEVERITY_LEVELS[severity] ?? 'info'
    const key = owner(collector, plugin)
    if (level !== 'info') flag(collector, key, level)
    const rows = problemRows(data[0])
    push(collector, key, { level, text: plugin ? `${plugin}: ${message}` : message, detail: code, ...(rows && { rows }), problem: true, timestamp })
  },
  'kubb:generation:end': endRun,
  'kubb:generation:summary'(collector, { data }) {
    collector.state.summary = data[0]
    endRun(collector)
  },
}

function collect(events: ReadonlyArray<RunLogEvent>): State {
  const collector: Collector = {
    state: {
      start: events[0]?.timestamp ?? 0,
      plugins: { total: 0, started: 0, failed: [], ended: 0 },
      passes: {},
      ended: false,
      order: [],
      lines: {},
      flagged: {},
    },
    commands: new Map(),
  }
  const { state } = collector

  for (const event of events as ReadonlyArray<GenerationEvent>) {
    const opened = OPENERS[event.type]
    if (opened) {
      state.open = opened
      see(collector, opened)
    }
    const handle = HANDLERS[event.type] as ((collector: Collector, event: GenerationEvent) => void) | undefined
    handle?.(collector, event)
    if (CLOSERS.has(event.type)) state.open = undefined
  }

  return state
}

type Summary = NonNullable<State['summary']>

/** `1 error · 2 warnings`, or nothing for a clean run. */
const summaryProblems = ({ errors, warnings }: Summary) => join(!!errors && plural(errors, 'error'), !!warnings && plural(warnings, 'warning'))

/** What a failed run names next to its heading: its problems, or else the plugins that failed. */
const failedDetail = (summary: Summary) => summaryProblems(summary) ?? (summary.failedPlugins ? `${plural(summary.failedPlugins, 'plugin')} failed` : undefined)

/** `Already up to date` when the run knows that it changed no file. */
const resultLabel = (changed: number, unchanged: number | undefined) =>
  unchanged !== undefined && !changed ? 'Already up to date' : `Generated ${plural(changed, 'file')}`

/**
 * The step a line without a step of its own goes to right now, such as `plugins` while plugins run, or `undefined`
 * between steps. The terminal holds such a line back while a step is open, since the step prints it when it ends.
 */
export function openRunStep(events: ReadonlyArray<RunLogEvent>): RunStepKey | undefined {
  return collect(events).open
}

const flaggedStatus = (flag: 'warn' | 'error' | undefined) =>
  flag === 'error' ? RunStepStatus.FAILED : flag === 'warn' ? RunStepStatus.WARNING : RunStepStatus.DONE

/**
 * Turns the events of one generation into the steps the terminal and Kubb Studio both show: parse, plugins, write,
 * format, lint, post-generate commands, and the result. It reads the events up to now, so a step that goes on is
 * `running`. Pass the events from one `kubb:generation:start` on.
 *
 * @example
 * ```ts
 * const steps = toRunLog(events)
 * // [{ key: 'parse', status: 'done', label: 'Parsed spec', detail: 'Pet Store · 6 schemas · 7 operations', duration: 44, lines: [] }, …]
 * ```
 */
export function toRunLog(events: ReadonlyArray<RunLogEvent>, { inMemory = false }: RunLogOptions = {}): Array<RunStep> {
  const state = collect(events)
  const { flagged, summary } = state
  const lines = (key: RunStepKey) => state.lines[key] ?? []
  // A run that ended closes every step it left open.
  const ended = state.ended

  const build: Record<RunStepKey, () => RunStep | undefined> = {
    [RunStepKey.PARSE]() {
      const key = RunStepKey.PARSE
      const { parse } = state
      if (!parse) {
        if (!ended) return { key, status: RunStepStatus.RUNNING, label: 'Parsing spec', lines: lines(key) }
        return { key, status: RunStepStatus.FAILED, label: 'Parsing spec failed', lines: lines(key) }
      }
      const detail = join(parse.title, parse.counts && plural(parse.counts.schemas, 'schema'), parse.counts && plural(parse.counts.operations, 'operation'))
      return { key, status: RunStepStatus.DONE, label: 'Parsed spec', detail, duration: parse.end - state.start, lines: lines(key) }
    },
    [RunStepKey.PLUGINS]() {
      const key = RunStepKey.PLUGINS
      const { plugins } = state
      const total = Math.max(plugins.total, plugins.started)
      const duration = plugins.start !== undefined && plugins.end !== undefined ? plugins.end - plugins.start : undefined
      if (plugins.failed.length) {
        const label = `${plugins.failed.length} of ${plural(total, 'plugin')} failed`
        return { key, status: RunStepStatus.FAILED, label, detail: plugins.failed.join(', '), duration, lines: lines(key) }
      }
      if (plugins.ended < plugins.started && !ended) {
        return { key, status: RunStepStatus.RUNNING, label: 'Running plugins', detail: `${plugins.ended}/${total}`, lines: lines(key) }
      }
      return { key, status: flaggedStatus(flagged[key]), label: `Ran ${plural(plugins.ended, 'plugin')}`, duration, lines: lines(key) }
    },
    [RunStepKey.FILES]() {
      const key = RunStepKey.FILES
      const { files } = state
      if (!files) return undefined
      if (files.end === undefined) {
        const label = inMemory ? 'Generating files' : 'Writing files'
        if (!ended) return { key, status: RunStepStatus.RUNNING, label, detail: `${files.processed}/${files.total}`, lines: lines(key) }
        return { key, status: RunStepStatus.FAILED, label: `${label} failed`, detail: `${files.processed}/${files.total}`, lines: lines(key) }
      }
      const unchanged = files.unchanged ?? 0
      const label = inMemory ? `Generated ${plural(files.total, 'file')} in memory` : `Wrote ${plural(files.total - unchanged, 'file')}`
      const detail = !inMemory && unchanged ? `${unchanged} unchanged` : undefined
      return { key, status: flaggedStatus(flagged[key]), label, detail, duration: files.end - files.start, lines: lines(key) }
    },
    [RunStepKey.FORMAT]: () => buildPass(RunStepKey.FORMAT),
    [RunStepKey.LINT]: () => buildPass(RunStepKey.LINT),
    [RunStepKey.COMMANDS]() {
      const key = RunStepKey.COMMANDS
      const current = state.passes[key]
      if (!current) return undefined
      const total = current.commands.length
      const failed = current.commands.filter((command) => command.failed).length
      const duration = current.end === undefined ? undefined : current.end - current.start
      if (failed || flagged[key] === 'error') {
        const label = total > 1 ? `${failed || 1} of ${plural(total, 'post-generate command')} failed` : 'Post-generate command failed'
        return { key, status: RunStepStatus.FAILED, label, duration, lines: lines(key) }
      }
      if (current.end === undefined && !ended) return { key, status: RunStepStatus.RUNNING, label: 'Running post-generate commands', lines: lines(key) }
      return { key, status: flaggedStatus(flagged[key]), label: `Ran ${plural(total, 'post-generate command')}`, duration, lines: lines(key) }
    },
    [RunStepKey.RESULT]() {
      const key = RunStepKey.RESULT
      if (!summary) return { key, status: RunStepStatus.RUNNING, label: 'Finishing', lines: lines(key) }
      const { duration, fileCount, warnings } = summary
      const problems = summaryProblems(summary)
      if (summary.status === 'failed') {
        return { key, status: RunStepStatus.FAILED, label: 'Generation failed', detail: failedDetail(summary), duration, lines: lines(key) }
      }
      const unchanged = state.files?.unchanged
      const changed = fileCount - (unchanged ?? 0)
      const status = warnings || flagged[key] === 'warn' ? RunStepStatus.WARNING : RunStepStatus.DONE
      return {
        key,
        status,
        label: resultLabel(changed, unchanged),
        detail: join(!!unchanged && `${unchanged} unchanged`, problems),
        duration,
        lines: lines(key),
      }
    },
  }

  function buildPass(key: PassKey): RunStep | undefined {
    const current = state.passes[key]
    if (!current) return undefined
    const names = PASSES[key]
    const detail = current.tool ? `${current.tool}${current.detected ? ', auto-detected' : ''}` : undefined
    const duration = current.end === undefined ? undefined : current.end - current.start
    if (flagged[key] === 'error') return { key, status: RunStepStatus.FAILED, label: names.failed, detail, duration, lines: lines(key) }
    if (current.end === undefined && !ended) return { key, status: RunStepStatus.RUNNING, label: names.running, detail, lines: lines(key) }
    // No tool was found, so nothing ran.
    const label = current.commands.length ? names.done : names.skipped
    return { key, status: flaggedStatus(flagged[key]), label, detail, duration, lines: lines(key) }
  }

  return Object.values(RunStepKey).flatMap((key) => {
    if (!state.order.includes(key)) return []
    const step = build[key]()
    return step ? [step] : []
  })
}
