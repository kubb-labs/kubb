import type { KubbHooks } from '@kubb/core'

/**
 * The Kubb lifecycle hooks a run publishes. The core registry remains extensible.
 * Adding a core hook does not publish it until it is listed here, serialized in `eventSerializer.ts`, and converted in
 * `toKubbEvent.ts`.
 */
export const generationHookTypes = [
  'kubb:plugin:start',
  'kubb:plugin:end',
  'kubb:build:start',
  'kubb:build:end',
  'kubb:files:processing:start',
  'kubb:files:processing:update',
  'kubb:files:processing:end',
  'kubb:info',
  'kubb:success',
  'kubb:warn',
  'kubb:error',
  'kubb:diagnostic',
  'kubb:generation:start',
  'kubb:generation:end',
  'kubb:generation:summary',
  'kubb:lifecycle:start',
  'kubb:lifecycle:end',
  'kubb:format:start',
  'kubb:format:end',
  'kubb:lint:start',
  'kubb:lint:end',
  'kubb:commands:start',
  'kubb:commands:end',
  'kubb:command:start',
  'kubb:command:line',
  'kubb:command:end',
] as const satisfies ReadonlyArray<keyof KubbHooks>

/**
 * One of the lifecycle hooks {@link generationHookTypes} publishes.
 */
export type GenerationHookType = (typeof generationHookTypes)[number]

/**
 * The JSON-safe payload of each published hook. These are flattened on purpose: a core hook
 * context holds live objects (a `Config`, a `Storage`) that cannot cross the wire.
 */
export type GenerationHookPayloads = {
  'kubb:plugin:start': [ctx: { plugin: { name: string } }]
  'kubb:plugin:end': [ctx: { plugin: { name: string }; duration: number; success: boolean }]
  'kubb:build:start': [
    ctx: {
      /** @deprecated Removed in Kubb v6. */
      config: { name?: string }
      adapter: { name: string }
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
    },
  ]
  'kubb:build:end': [
    ctx: {
      /** @deprecated Read `files` in the result of the run. Removed in Kubb v6. */
      files: Array<{ path: string; name: string }>
      /** @deprecated Removed in Kubb v6. */
      outputDir: string
    },
  ]
  'kubb:files:processing:start': [ctx: { total: number }]
  'kubb:files:processing:update': [
    ctx: {
      files: Array<{
        file: string
        processed: number
        total: number
        percentage: number
      }>
    },
  ]
  /**
   * `unchanged` counts the files the storage already held with the same content. An older runner leaves it out.
   */
  'kubb:files:processing:end': [ctx: { total: number; unchanged?: number }]
  'kubb:info': [ctx: { message: string; info?: string }]
  'kubb:success': [ctx: { message: string; info?: string }]
  'kubb:warn': [ctx: { message: string; info?: string }]
  'kubb:error': [ctx: { message: string; stack?: string }]
  'kubb:diagnostic': [
    ctx: {
      code: string
      message: string
      severity: string
      location?: { kind: string; pointer?: string; ref?: string }
      help?: string
      plugin?: string
      /** @deprecated Removed in Kubb v6. */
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
    },
  ]
  'kubb:generation:start': [ctx: { name?: string; plugins: number }]
  /**
   * A run finished. See `kubb:build:end` for files, `kubb:generation:summary` for the count, and
   * `readFiles` for contents.
   */
  'kubb:generation:end': []
  /**
   * `errors` and `warnings` count the run's problems. An older runner leaves them out.
   */
  'kubb:generation:summary': [
    ctx: { duration: number; fileCount: number; failedPlugins: number; status: 'success' | 'failed'; errors?: number; warnings?: number },
  ]
  'kubb:lifecycle:start': []
  'kubb:lifecycle:end': []
  'kubb:format:start': []
  'kubb:format:end': []
  'kubb:lint:start': []
  'kubb:lint:end': []
  'kubb:commands:start': []
  'kubb:commands:end': []
  /**
   * `name` is the label of a named `output.postGenerate` command. Paths in `args` are relative to the project root.
   */
  'kubb:command:start': [ctx: { id?: string; command: string; name?: string; args?: Array<string> }]
  'kubb:command:line': [ctx: { id: string; line: string }]
  'kubb:command:end': [
    ctx: {
      id?: string
      command: string
      name?: string
      args?: Array<string>
      success: boolean
      /**
       * The exit code of a command that ran and failed.
       */
      exitCode?: number
      error?: { message: string; stack?: string }
    },
  ]
}

/**
 * A step a run reports on. The result is not one: `kubb:result` ends the run. The list is open, so a reader shows a
 * step it does not know under the `label` the step sends.
 */
export type KubbStep = 'parse' | 'plugins' | 'files' | 'format' | 'lint' | 'commands' | (string & {})

/**
 * The command a run belongs to. The list is open, so a reader shows a command it does not know by the labels the run
 * sends. Kubb v6 sends only `generate`.
 *
 * @deprecated Kubb v6 sends only `generate`. Removed in Kubb v6.
 */
export type KubbCommand = 'generate' | 'validate' | 'add' | 'remove' | 'update' | 'studio:push' | 'studio:build' | (string & {})

/**
 * What an action is. The list is open, so a reader shows a kind it does not know as a plain line.
 */
export type KubbActionKind = 'plugin' | 'command' | (string & {})

/**
 * The event names a run sends. A step or an action says which one it is about in its payload, so a new step needs no
 * new name.
 */
export const kubbEventTypes = [
  'kubb:start',
  'kubb:step:start',
  'kubb:step:progress',
  'kubb:step:end',
  'kubb:action:start',
  'kubb:action:output',
  'kubb:action:end',
  'kubb:message',
  'kubb:diagnostic',
  'kubb:result',
] as const

/**
 * One of the event names in {@link kubbEventTypes}.
 */
export type KubbEventType = (typeof kubbEventTypes)[number]

/**
 * The JSON-safe payload of each event in {@link kubbEventTypes}: one object per event.
 */
export type KubbEventPayloads = {
  /**
   * A run of `command` started. `plugins` counts the plugins a generation runs, and `kubbVersion` is the Kubb version
   * of the runner. `capabilities` names what the runner supports beside these events. It is an open list: skip a
   * value you do not know. Kubb v6 names it `kubb:run:start`.
   */
  'kubb:start': {
    /** @deprecated Kubb v6 sends events of a generation only. Removed in Kubb v6. */
    command: KubbCommand
    name?: string
    /** @deprecated Kubb v6 sends it as the `total` of `kubb:step:start` with `step: 'plugins'`. Removed in Kubb v6. */
    plugins?: number
    /** @deprecated Removed in Kubb v6. */
    kubbVersion?: string
    /** @deprecated Removed in Kubb v6. */
    capabilities?: Array<string>
  }
  /**
   * `label` is the heading of a step the reader has no label of its own for. `total` counts what the step works
   * through, such as the files to write.
   */
  'kubb:step:start': {
    step: KubbStep
    /** @deprecated Removed in Kubb v6. */
    label?: string
    total?: number
  }
  /**
   * How far a running step is. `items` names what it just finished, such as the files it wrote.
   */
  'kubb:step:progress': { step: KubbStep; completed?: number; total?: number; items?: Array<string> }
  /**
   * A step ended. The parse step carries what it read, the plugins step the files it built, and the files step how
   * many it wrote and left unchanged. Kubb v6 names it `kubb:step:done`.
   */
  'kubb:step:end': { step: KubbStep } & Partial<
    GenerationHookPayloads['kubb:build:start'][0] & GenerationHookPayloads['kubb:build:end'][0] & GenerationHookPayloads['kubb:files:processing:end'][0]
  >
  /**
   * One plugin or one command started. A plugin names its `step`. A command runs in the step that is open.
   */
  'kubb:action:start': { id?: string; kind: KubbActionKind; step?: KubbStep; name?: string; command?: string; args?: Array<string> }
  'kubb:action:output': { id: string; line: string }
  /**
   * `duration` is the plugin's own time in milliseconds. `exitCode` is set for a command that ran and failed. Kubb v6
   * names it `kubb:action:done`.
   */
  'kubb:action:end': {
    id?: string
    kind: KubbActionKind
    step?: KubbStep
    name?: string
    command?: string
    /** @deprecated Read `args` of `kubb:action:start`. Removed in Kubb v6. */
    args?: Array<string>
    /** @deprecated Kubb v6 sends a `status`, `success` or `failed`. Removed in Kubb v6. */
    success: boolean
    duration?: number
    exitCode?: number
    error?: {
      message: string
      /** @deprecated Removed in Kubb v6. */
      stack?: string
    }
  }
  /**
   * `details` are the lines under the message, such as the packages a step installs. Kubb v6 sends only the levels
   * `info` and `warn`. It sends an `error` as `kubb:diagnostic`, and `kubb:action:done` says what a `success` said.
   */
  'kubb:message': {
    level: 'info' | 'success' | 'warn' | 'error'
    message: string
    /** @deprecated Kubb v6 puts it in `message`. Removed in Kubb v6. */
    info?: string
    /** @deprecated Removed in Kubb v6. */
    stack?: string
    /** @deprecated Removed in Kubb v6. */
    details?: Array<string>
  }
  'kubb:diagnostic': GenerationHookPayloads['kubb:diagnostic'][0]
  /**
   * The run ended. `status` is an open list: read one you do not know as a warning. `label` is the outcome in words,
   * which a generation leaves to the reader, and `details` are the lines under it. `fileCount` and `failedPlugins`
   * come from a generation, and `errors` and `warnings` count the run's problems. Kubb v6 names it `kubb:run:done` and
   * sends only `success` and `failed`.
   */
  'kubb:result': {
    duration: number
    status: 'success' | 'failed' | 'warning' | 'planned' | 'canceled' | (string & {})
    /** @deprecated Removed in Kubb v6. */
    label?: string
    /** @deprecated Removed in Kubb v6. */
    details?: Array<string>
    fileCount?: number
    /** @deprecated Read `errors`. Removed in Kubb v6. */
    failedPlugins?: number
    errors?: number
    warnings?: number
  }
}

/**
 * A Kubb event before it gets its envelope: the name and the payload.
 */
export type SerializedEvent = { [TType in KubbEventType]: { type: TType; data: KubbEventPayloads[TType] } }[KubbEventType]

/**
 * The envelope around one event: the run it belongs to and when it happened. Cap'n Web streams preserve the order the runner emitted them in, so the
 * receiver replays a run by reading the stream straight through.
 */
export type KubbEvent = SerializedEvent & { run: { id: string }; timestamp: number }
