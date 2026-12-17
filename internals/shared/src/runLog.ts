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
  [RunStepKey.FORMAT]: { running: 'Formatting', done: 'Formatted', failed: 'Formatting failed' },
  [RunStepKey.LINT]: { running: 'Linting', done: 'Linted', failed: 'Linting failed' },
} as const

type PassKey = keyof typeof PASSES

const OPENERS: Partial<Record<GenerationEvent['type'], RunStepKey>> = {
  'kubb:plugin:start': RunStepKey.PLUGINS,
  'kubb:files:processing:start': RunStepKey.FILES,
  'kubb:format:start': RunStepKey.FORMAT,
  'kubb:lint:start': RunStepKey.LINT,
  'kubb:hooks:start': RunStepKey.COMMANDS,
}

const CLOSERS = new Set<GenerationEvent['type']>(['kubb:files:processing:end', 'kubb:format:end', 'kubb:lint:end', 'kubb:hooks:end'])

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

function collect(events: ReadonlyArray<RunLogEvent>): State {
  const state: State = {
    start: events[0]?.timestamp ?? 0,
    plugins: { total: 0, started: 0, failed: [], ended: 0 },
    passes: {},
    ended: false,
    order: [],
    lines: {},
    flagged: {},
  }
  const commands = new Map<string, Command>()
  let anonymous = 0

  const see = (key: RunStepKey) => {
    if (!state.order.includes(key)) state.order.push(key)
  }
  const push = (key: RunStepKey, line: RunLogLine) => {
    see(key)
    ;(state.lines[key] ??= []).push(line)
  }
  const flag = (key: RunStepKey, level: 'warn' | 'error') => {
    if (state.flagged[key] !== 'error') state.flagged[key] = level
  }
  // A line about no step in particular goes to the step that is open, or else to the result.
  const owner = (plugin?: string): RunStepKey => state.open ?? (plugin && state.order.includes(RunStepKey.PLUGINS) ? RunStepKey.PLUGINS : RunStepKey.RESULT)
  const pass = () => (state.open && state.open in state.passes ? state.passes[state.open as PassKey] : undefined)

  for (const event of events as ReadonlyArray<GenerationEvent>) {
    const { timestamp } = event
    const opened = OPENERS[event.type]
    if (opened) {
      state.open = opened
      see(opened)
    }

    switch (event.type) {
      case 'kubb:generation:start':
        state.start = timestamp
        state.plugins.total = event.data[0].plugins
        see(RunStepKey.PARSE)
        break
      case 'kubb:build:start': {
        const { adapter, nodeCounts, title, input } = event.data[0]
        state.parse = { end: timestamp, title, counts: nodeCounts, input, adapter: adapter.name }
        see(RunStepKey.PARSE)
        push(RunStepKey.PARSE, { level: 'info', text: join(input, `adapter ${adapter.name}`)!, verbose: true, timestamp })
        break
      }
      case 'kubb:plugin:start':
        state.plugins.start ??= timestamp
        state.plugins.started++
        break
      case 'kubb:plugin:end': {
        const { plugin, duration, success } = event.data[0]
        state.plugins.end = timestamp
        state.plugins.ended++
        if (!success) state.plugins.failed.push(plugin.name)
        push(RunStepKey.PLUGINS, { level: success ? 'success' : 'error', text: plugin.name, duration: Math.round(duration), timestamp })
        break
      }
      case 'kubb:files:processing:start':
        state.files = { start: timestamp, total: event.data[0].total, processed: 0 }
        break
      case 'kubb:files:processing:update':
        for (const file of event.data[0].files) {
          if (state.files) state.files.processed = file.processed
          push(RunStepKey.FILES, { level: 'info', text: file.file, verbose: true, timestamp })
        }
        break
      case 'kubb:files:processing:end':
        if (state.files) Object.assign(state.files, { end: timestamp, processed: event.data[0].total, unchanged: event.data[0].unchanged })
        break
      case 'kubb:format:start':
      case 'kubb:lint:start':
      case 'kubb:hooks:start':
        state.passes[opened as PassKey] = { start: timestamp, commands: [] }
        break
      case 'kubb:format:end':
      case 'kubb:lint:end':
      case 'kubb:hooks:end': {
        const current = pass()
        if (current) current.end = timestamp
        break
      }
      case 'kubb:hook:start': {
        const { id = `anonymous-${anonymous++}`, command } = event.data[0]
        const current = pass()
        const entry: Command = { line: { level: 'info', text: commandLabel(event.data[0]), timestamp }, start: timestamp }
        commands.set(id, entry)
        if (!current) {
          push(owner(), entry.line)
          break
        }
        current.commands.push(entry)
        current.tool ??= command
        // The heading of a format or lint step names the tool, so its command line is extra detail.
        if (state.open !== RunStepKey.COMMANDS) entry.line.verbose = true
        push(state.open!, entry.line)
        break
      }
      case 'kubb:hook:line': {
        const { id, line } = event.data[0]
        if (commands.has(id) || state.open) push(owner(), { level: 'output', text: line, timestamp })
        break
      }
      case 'kubb:hook:end': {
        const { id, success, exitCode, error } = event.data[0]
        const entry = id ? commands.get(id) : undefined
        if (!entry) break
        entry.failed = !success
        Object.assign(entry.line, {
          level: success ? 'success' : 'error',
          duration: timestamp - entry.start,
          verbose: success ? entry.line.verbose : undefined,
        })
        if (!success) {
          entry.line.detail = exitCode === undefined ? error?.message : `exit code ${exitCode}`
          if (state.open) flag(state.open, 'error')
        }
        break
      }
      case 'kubb:info': {
        const { message, info } = event.data[0]
        const current = pass()
        // The heading of the step says which tool was found.
        if (current && state.open !== RunStepKey.COMMANDS && /^Auto-detected /.test(message)) {
          current.detected = true
          break
        }
        push(owner(), { level: 'info', text: message, detail: info, timestamp })
        break
      }
      case 'kubb:success': {
        // Inside a pass, the step and its commands already say that they finished.
        if (pass()) break
        const { message, info } = event.data[0]
        push(owner(), { level: 'success', text: message, detail: info, timestamp })
        break
      }
      case 'kubb:warn': {
        const { message, info } = event.data[0]
        const key = owner()
        flag(key, 'warn')
        push(key, { level: 'warn', text: message, detail: info, problem: true, timestamp })
        break
      }
      case 'kubb:error': {
        const key = owner()
        flag(key, 'error')
        push(key, { level: 'error', text: event.data[0].message, problem: true, timestamp })
        break
      }
      case 'kubb:diagnostic': {
        const { code, message, severity, help, plugin, position, docsUrl } = event.data[0]
        const level = severity === 'error' ? 'error' : severity === 'warning' ? 'warn' : 'info'
        const key = owner(plugin)
        if (level !== 'info') flag(key, level)
        const rows: NonNullable<RunLogLine['rows']> = []
        if (position) rows.push({ label: 'at', text: `${position.file}:${position.line}:${position.column}` })
        if (help) rows.push({ label: 'fix', text: help })
        if (docsUrl) rows.push({ label: 'docs', text: docsUrl })
        push(key, { level, text: plugin ? `${plugin}: ${message}` : message, detail: code, ...(rows.length && { rows }), problem: true, timestamp })
        break
      }
      case 'kubb:generation:end':
        state.ended = true
        see(RunStepKey.RESULT)
        break
      case 'kubb:generation:summary':
        state.summary = event.data[0]
        state.ended = true
        see(RunStepKey.RESULT)
        break
      default:
        break
    }

    if (CLOSERS.has(event.type)) state.open = undefined
  }

  return state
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
      return { key, status: flaggedStatus(flagged[key]), label: 'Parsed spec', detail, duration: parse.end - state.start, lines: lines(key) }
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
      const { duration, fileCount, errors, warnings, failedPlugins } = summary
      const problems = join(errors ? plural(errors, 'error') : undefined, warnings ? plural(warnings, 'warning') : undefined)
      if (summary.status === 'failed') {
        const detail = problems ?? (failedPlugins ? `${plural(failedPlugins, 'plugin')} failed` : undefined)
        return { key, status: RunStepStatus.FAILED, label: 'Generation failed', detail, duration, lines: lines(key) }
      }
      const unchanged = state.files?.unchanged
      const changed = fileCount - (unchanged ?? 0)
      const label = unchanged !== undefined && !changed ? 'Already up to date' : `Generated ${plural(changed, 'file')}`
      const status = warnings || flagged[key] === 'warn' ? RunStepStatus.WARNING : RunStepStatus.DONE
      return { key, status, label, detail: join(unchanged ? `${unchanged} unchanged` : undefined, problems), duration, lines: lines(key) }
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
    return { key, status: flaggedStatus(flagged[key]), label: names.done, detail, duration, lines: lines(key) }
  }

  return Object.values(RunStepKey).flatMap((key) => {
    if (!state.order.includes(key)) return []
    const step = build[key]()
    return step ? [step] : []
  })
}
