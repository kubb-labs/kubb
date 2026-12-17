import type { KubbHooks } from '@kubb/core'

/**
 * The public, JSON-safe subset of Kubb lifecycle hooks. The core registry remains extensible;
 * adding a core hook does not publish it to Studio until it is listed here and projected in `generationProjections.ts`.
 */
export const generationEventTypes = [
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
 * One of the lifecycle hooks {@link generationEventTypes} publishes.
 */
export type GenerationEventType = (typeof generationEventTypes)[number]

/**
 * The JSON-safe payload each published event carries. These are flattened on purpose: a core hook
 * context holds live objects (a `Config`, a `Storage`) that cannot cross the wire.
 */
export type GenerationEventPayloads = {
  'kubb:plugin:start': [ctx: { plugin: { name: string } }]
  'kubb:plugin:end': [ctx: { plugin: { name: string }; duration: number; success: boolean }]
  'kubb:build:start': [
    ctx: {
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
  'kubb:build:end': [ctx: { files: Array<{ path: string; name: string }>; outputDir: string }]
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
 * Versioned envelope around one lifecycle event. Cap'n Web streams preserve the order the runner
 * emitted them in, so the receiver replays a run by reading the stream straight through.
 */
export type GenerationEvent = {
  [TType in GenerationEventType]: { type: TType; data: GenerationEventPayloads[TType] }
}[GenerationEventType] & {
  version: 1
  run: { id: string }
  timestamp: number
}
