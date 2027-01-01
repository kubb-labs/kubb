import type { DiagnosticLocation, DiagnosticSeverity } from '../diagnostics/diagnostics.ts'

/**
 * A step a run reports on. The result is not one: `kubb:run:done` ends the run. The list is open, so a reader shows a
 * step it does not know under its name.
 */
export type KubbStep = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | (string & {})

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
   * The generation of one config started. `name` is the config's name.
   */
  'kubb:run:start': { name?: string | undefined }
  /**
   * `total` counts what the step works through, such as the plugins to run or the files to write.
   */
  'kubb:step:start': { step: KubbStep; total?: number | undefined }
  /**
   * How far a running step is. `items` names what it just finished, such as the files it wrote. `nodes` counts the
   * schemas and operations that every plugin visited, which the plugins step reports in place of `completed` and
   * `total`: those count plugins.
   */
  'kubb:step:progress': {
    step: KubbStep
    completed?: number | undefined
    total?: number | undefined
    items?: Array<string> | undefined
    nodes?: { completed: number; total: number } | undefined
  }
  /**
   * A step ended. The parse step carries what it read, and the files step how many files it wrote and left unchanged.
   */
  'kubb:step:done': {
    step: KubbStep
    adapter?: { name: string } | undefined
    /**
     * How many schemas and operations the spec holds. An older runner leaves it out.
     */
    nodeCounts?: { schemas: number; operations: number } | undefined
    /**
     * The spec's `info.title`.
     */
    title?: string | undefined
    /**
     * The config's input as the terminal shows it: a path relative to the root, or a URL. Left out for inline data.
     */
    input?: string | undefined
    total?: number | undefined
    /**
     * How many files already held the same content. An older runner leaves it out.
     */
    unchanged?: number | undefined
  }
  /**
   * One plugin or one command started, in `step`. An older runner leaves the `step` of a command out. `name` is the
   * plugin, or the label of a named `output.postGenerate` command. Paths in `args` are relative to the project root.
   */
  'kubb:action:start': {
    id: string
    kind: KubbActionKind
    step?: KubbStep | undefined
    name?: string | undefined
    command?: string | undefined
    args?: Array<string> | undefined
  }
  'kubb:action:output': { id: string; line: string }
  /**
   * `duration` is the plugin's own time or the command's time, in milliseconds. `exitCode` is set for a command that
   * ran and failed.
   */
  'kubb:action:done': {
    id: string
    kind: KubbActionKind
    step?: KubbStep | undefined
    name?: string | undefined
    command?: string | undefined
    duration: number
  } & ({ status: 'success' } | { status: 'failed'; error: { message: string }; exitCode?: number | undefined })
  'kubb:message': { level: 'info' | 'warn'; message: string }
  /**
   * Every problem, whether it has a code or not. A thrown error without one, such as a crash, has the code `KUBB_UNKNOWN`.
   */
  'kubb:diagnostic': {
    code: string
    message: string
    severity: DiagnosticSeverity
    location?: DiagnosticLocation | undefined
    help?: string | undefined
    plugin?: string | undefined
    /**
     * Where to report the crash of an extension, from its `meta.issues`.
     */
    issues?: string | undefined
    /**
     * Where the problem sits in the spec, with `file` relative to the project root. Left out for a URL, inline
     * data, or a file outside the root.
     */
    position?: { file: string; line: number; column: number } | undefined
    /**
     * The kubb.dev page for the code. Left out for an uncoded problem, and by an older runner.
     */
    docsUrl?: string | undefined
  }
  /**
   * The generation ended. `errors` and `warnings` count its problems.
   */
  'kubb:run:done': { duration: number; fileCount: number; warnings: number } & ({ status: 'success' } | { status: 'failed'; errors: number })
}

/**
 * One of the event names a run sends.
 */
export type KubbEventType = keyof KubbEventPayloads

const names = {
  runStart: 'kubb:run:start',
  stepStart: 'kubb:step:start',
  stepProgress: 'kubb:step:progress',
  stepDone: 'kubb:step:done',
  actionStart: 'kubb:action:start',
  actionOutput: 'kubb:action:output',
  actionDone: 'kubb:action:done',
  message: 'kubb:message',
  diagnostic: 'kubb:diagnostic',
  runDone: 'kubb:run:done',
} as const satisfies Record<string, KubbEventType>

export type RunEventNames = typeof names

/**
 * The name of each event, to compare `event.type` with. {@link registerEventNames} adds the names of another package,
 * such as `eventName.studioConnected` once `@kubb/studio` is loaded.
 *
 * @example
 * `if (event.type === eventName.stepDone) console.log(event.data.step)`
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
 * The envelope around one event: the run it belongs to, and when it happened.
 */
export type KubbEvent = KubbEventInput & { run: { id: string }; timestamp: number }

/**
 * Whether a full queue may drop `event`: a progress update, or a message of level `info`. Every other event has to arrive.
 */
export function isLossy({ type, data }: KubbEventInput): boolean {
  if (type === eventName.stepProgress) return true

  return type === eventName.message && data.level === 'info'
}
