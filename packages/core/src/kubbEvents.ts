/**
 * A step a run reports on. The result is not one: `kubb:result` ends the run. The list is open, so a reader shows a
 * step it does not know under the `label` the step sends.
 */
export type KubbStep = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | (string & {})

/**
 * The command a run belongs to. The list is open, so a reader shows a command it does not know by the labels the run
 * sends.
 */
export type KubbCommand = 'generate' | 'validate' | 'add' | 'remove' | 'update' | 'studio:push' | 'studio:build' | (string & {})

/**
 * What an action is. The list is open, so a reader shows a kind it does not know as a plain line.
 */
export type KubbActionKind = 'plugin' | 'command' | (string & {})

/**
 * The JSON-safe payload of each event a run sends: one object per event. A step or an action says which one it is
 * about in its payload, so a new step needs no new name.
 */
export type KubbEventPayloads = {
  /**
   * A run of `command` started. `plugins` counts the plugins a generation runs, and `kubbVersion` is the Kubb version
   * of the runner. `capabilities` names what the runner supports beside these events. It is an open list: skip a
   * value you do not know. `protocol` is the version of this event format. A Kubb 5 runner leaves it out.
   */
  'kubb:start': { command: KubbCommand; name?: string; plugins?: number; kubbVersion?: string; capabilities?: Array<string>; protocol?: number }
  /**
   * `label` is the heading of a step the reader has no label of its own for. `total` counts what the step works
   * through, such as the files to write.
   */
  'kubb:step:start': { step: KubbStep; label?: string; total?: number }
  /**
   * How far a running step is. `items` names what it just finished, such as the files it wrote. `nodes` counts the
   * schemas and operations that every plugin visited, which the plugins step reports in place of `completed` and
   * `total`: those count plugins.
   */
  'kubb:step:progress': {
    step: KubbStep
    completed?: number
    total?: number
    items?: Array<string>
    nodes?: { completed: number; total: number }
  }
  /**
   * A step ended. The parse step carries what it read, the plugins step the files it built, and the files step how
   * many it wrote and left unchanged.
   */
  'kubb:step:end': {
    step: KubbStep
    config?: { name?: string }
    adapter?: { name: string }
    /**
     * How many schemas and operations the spec holds. An older runner leaves it out.
     */
    nodeCounts?: { schemas: number; operations: number }
    /**
     * The spec's `info.title`.
     */
    title?: string
    /**
     * The config's input as the terminal shows it: a path relative to the root, or a URL. Left out for inline data.
     */
    input?: string
    files?: Array<{ path: string; name: string }>
    outputDir?: string
    total?: number
    /**
     * How many files already held the same content. An older runner leaves it out.
     */
    unchanged?: number
  }
  /**
   * One plugin or one command started, in `step`. An older runner leaves the `step` of a command out. `name` is the
   * plugin, or the label of a named `output.postGenerate` command. Paths in `args` are relative to the project root.
   */
  'kubb:action:start': { id?: string; kind: KubbActionKind; step?: KubbStep; name?: string; command?: string; args?: Array<string> }
  'kubb:action:output': { id: string; line: string }
  /**
   * `duration` is the plugin's own time or the command's time, in milliseconds. An older runner leaves it out for a
   * command. `exitCode` is set for a command that ran and failed.
   */
  'kubb:action:end': {
    id?: string
    kind: KubbActionKind
    step?: KubbStep
    name?: string
    command?: string
    args?: Array<string>
    success: boolean
    duration?: number
    exitCode?: number
    error?: { message: string; stack?: string }
  }
  /**
   * `details` are the lines under the message, such as the packages a step installs.
   */
  'kubb:message': { level: 'info' | 'success' | 'warn' | 'error'; message: string; info?: string; stack?: string; details?: Array<string> }
  'kubb:diagnostic': {
    code: string
    message: string
    severity: string
    location?: { kind: string; pointer?: string; ref?: string }
    help?: string
    plugin?: string
    stack?: string
    /**
     * Where the problem sits in the spec, with `file` relative to the project root. Left out for a URL, inline
     * data, or a file outside the root.
     */
    position?: { file: string; line: number; column: number }
    /**
     * The kubb.dev page for the code. Left out for an uncoded problem, and by an older runner.
     */
    docsUrl?: string
  }
  /**
   * The run ended. `status` is an open list: read one you do not know as a warning. `label` is the outcome in words,
   * which a generation leaves to the reader, and `details` are the lines under it. `fileCount` and `failedPlugins`
   * come from a generation, and `errors` and `warnings` count the run's problems.
   */
  'kubb:result': {
    duration: number
    status: 'success' | 'failed' | 'warning' | 'planned' | 'canceled' | (string & {})
    label?: string
    details?: Array<string>
    fileCount?: number
    failedPlugins?: number
    errors?: number
    warnings?: number
  }
}

/**
 * One of the event names a run sends.
 */
export type KubbEventType = keyof KubbEventPayloads

const names = {
  start: 'kubb:start',
  stepStart: 'kubb:step:start',
  stepProgress: 'kubb:step:progress',
  stepEnd: 'kubb:step:end',
  actionStart: 'kubb:action:start',
  actionOutput: 'kubb:action:output',
  actionEnd: 'kubb:action:end',
  message: 'kubb:message',
  diagnostic: 'kubb:diagnostic',
  result: 'kubb:result',
} as const satisfies Record<string, KubbEventType>

export type RunEventNames = typeof names

/**
 * The name of each event, to compare `event.type` with. {@link registerEventNames} adds the names of another package,
 * such as `eventName.studioConnected` once `@kubb/studio` is loaded.
 *
 * @example
 * `if (event.type === eventName.stepEnd) console.log(event.data.step)`
 */
export const eventName = names as Readonly<Kubb.EventNameRegistry>

/**
 * Adds the event names of a package to {@link eventName}. Type them in `Kubb.EventNameRegistry`.
 *
 * @example
 * `registerEventNames({ studioConnected: 'studio:connected' })`
 */
export function registerEventNames(added: Partial<Kubb.EventNameRegistry>): void {
  Object.assign(names, added)
}

/**
 * What `run.emit()` takes: an event's name and payload, before the run adds the envelope.
 */
export type KubbEventInput = { [TType in KubbEventType]: { type: TType; data: KubbEventPayloads[TType] } }[KubbEventType]

/**
 * The envelope around one event: the run it belongs to, when it happened, and `seq`, its place in the run from 0. A gap
 * in `seq` is an event a full queue dropped. A Kubb 5 runner sends no `seq`.
 */
export type KubbEvent = KubbEventInput & { seq?: number; run: { id: string }; timestamp: number }

/**
 * Whether a full queue may drop `event`: a progress update, or a message of level `info` or `success`. Every other
 * event has to arrive.
 */
export function isLossy({ type, data }: KubbEventInput): boolean {
  if (type === eventName.stepProgress) return true

  return type === eventName.message && (data.level === 'info' || data.level === 'success')
}
