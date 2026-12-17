import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Diagnostics, getInputKind } from '@kubb/core'
import type { Config, Diagnostic, DiagnosticPosition, KubbHooks } from '@kubb/core'
import type { GenerationEventPayloads, GenerationEventType, GenerationHookPayloads, GenerationHookType } from './generationEvents.ts'
import { upgradeEvent } from './upgradeEvent.ts'
import { relativeStoragePath } from './generation.ts'
import { getInputPath } from './specPosition.ts'

// One serializer per published hook. A hook without one fails to compile.
type Serializers = { [TType in GenerationHookType]: (...args: KubbHooks[TType]) => GenerationHookPayloads[TType] }

export type EventSerializerOptions = {
  /**
   * Sends error stacks. They hold local paths and source lines, so they stay off by default.
   */
  debug?: boolean
  /**
   * Where each diagnostic sits in the spec, when the caller located it before the event is serialized.
   */
  diagnosticPositions?: WeakMap<Diagnostic, DiagnosticPosition>
  /**
   * The Kubb version of the runner, sent with `kubb:start`.
   */
  kubbVersion?: string
  /**
   * What the runner supports beside the events, sent with `kubb:start`.
   *
   * @default []
   */
  capabilities?: Array<string>
}

/**
 * A generation event before it gets its envelope: the name and the payload.
 */
export type SerializedEvent = { [TType in GenerationEventType]: { type: TType; data: GenerationEventPayloads[TType] } }[GenerationEventType]

export type RootPatternOptions = {
  root: string
  /**
   * The path functions to read `root` with, such as `path.win32` for a Windows root.
   *
   * @default path
   */
  pathApi?: Pick<typeof path, 'parse' | 'sep'>
}

// The config's input as a log shows it: a file path as written, or a URL without its query. `undefined` for inline data.
function formatInput(config: Config): string | undefined {
  const input = getInputPath(config)
  if (!input) return undefined

  const kind = getInputKind(input)
  if (kind === 'file') return input
  if (kind !== 'url' || !URL.canParse(input)) return undefined

  const { origin, pathname } = new URL(input)

  return `${origin}${pathname}`
}

/**
 * The pattern that finds the project root in a text, or `undefined` for a filesystem root, which would match every
 * separator. The root matches only as a whole path, so `/srv/app` leaves `/srv/application` and `/home/srv/app` alone.
 * A Windows root also matches with forward slashes and in another letter case, as tools print it. The capture group
 * holds the separator after the root, if there is one.
 */
export function createRootPattern({ root, pathApi = path }: RootPatternOptions): RegExp | undefined {
  if (pathApi.parse(root).root === root) return undefined

  const windows = pathApi.sep === '\\'
  const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const source = windows ? escaped.replaceAll('\\\\', '[\\\\/]') : escaped

  // A dot after the root only blocks the match before a name, so the period that ends a sentence does not.
  return new RegExp(`(?<![\\w.-])${source}(?:([\\\\/])|(?![\\w-]|\\.\\w))`, windows ? 'gi' : 'g')
}

function createSerializers({ debug = false, diagnosticPositions }: EventSerializerOptions): Serializers {
  const debugStack = (error: Error | undefined) => (debug && error?.stack ? stripVTControlCharacters(error.stack) : undefined)
  // The root of the generation in flight, set when it starts.
  let rootPattern: RegExp | undefined
  const setRoot = (root: string) => {
    rootPattern = createRootPattern({ root: path.resolve(root) })
  }
  const relativeToRoot = (text: string) => (rootPattern ? text.replace(rootPattern, (_match, separator?: string) => (separator ? '' : '.')) : text)
  const cleanText = (text: string) => relativeToRoot(stripVTControlCharacters(text))
  const cleanArgs = (args: ReadonlyArray<string> | undefined) => (args ? args.map(relativeToRoot) : undefined)

  return {
    'kubb:plugin:start': ({ plugin }) => [{ plugin: { name: plugin.name } }],
    'kubb:plugin:end': ({ plugin, duration, success }) => [{ plugin: { name: plugin.name }, duration, success }],
    'kubb:build:start': ({ config, adapter, meta, nodeCounts }) => {
      setRoot(config.root)
      const input = formatInput(config)

      return [
        {
          config: { name: config.name },
          adapter: { name: adapter.name },
          nodeCounts,
          title: meta?.title && stripVTControlCharacters(meta.title),
          input: input && relativeToRoot(input),
        },
      ]
    },
    'kubb:build:end': ({ files, config, outputDir }) => [
      { files: files.map((file) => ({ path: relativeStoragePath({ root: config.root, filePath: file.path }), name: file.name })), outputDir },
    ],
    'kubb:files:processing:start': ({ files }) => [{ total: files.length }],
    'kubb:files:processing:update': ({ files }) => [
      {
        files: files.map(({ file, processed, total, percentage, config }) => ({
          file: relativeStoragePath({ root: config.root, filePath: file.path }),
          processed,
          total,
          percentage,
        })),
      },
    ],
    'kubb:files:processing:end': ({ files, unchanged }) => [{ total: files.length, unchanged: unchanged.length }],
    'kubb:info': ({ message, info }) => [{ message: cleanText(message), info }],
    'kubb:success': ({ message, info }) => [{ message: cleanText(message), info }],
    'kubb:warn': ({ message, info }) => [{ message: cleanText(message), info }],
    'kubb:error': ({ error }) => [{ message: cleanText(error.message), stack: debugStack(error) }],
    'kubb:diagnostic': ({ diagnostic }) => [
      {
        code: diagnostic.code,
        message: cleanText(diagnostic.message),
        severity: diagnostic.severity,
        location: 'location' in diagnostic ? diagnostic.location : undefined,
        help: 'help' in diagnostic && diagnostic.help !== undefined ? stripVTControlCharacters(diagnostic.help) : undefined,
        plugin: 'plugin' in diagnostic ? diagnostic.plugin : undefined,
        stack: 'cause' in diagnostic ? debugStack(diagnostic.cause) : undefined,
        position: diagnosticPositions?.get(diagnostic),
        docsUrl: Diagnostics.isProblem(diagnostic) && diagnostic.code !== Diagnostics.code.unknown ? Diagnostics.docsUrl(diagnostic.code) : undefined,
      },
    ],
    'kubb:generation:start': ({ config }) => {
      setRoot(config.root)

      return [{ name: config.name, plugins: config.plugins.length }]
    },
    'kubb:generation:end': () => [],
    'kubb:generation:summary': ({ duration, fileCount, failedPlugins, status, errors, warnings }) => [
      { duration, fileCount, failedPlugins, status, errors, warnings },
    ],
    'kubb:lifecycle:start': () => [],
    'kubb:lifecycle:end': () => [],
    'kubb:format:start': () => [],
    'kubb:format:end': () => [],
    'kubb:lint:start': () => [],
    'kubb:lint:end': () => [],
    'kubb:commands:start': () => [],
    'kubb:commands:end': () => [],
    'kubb:command:start': ({ id, command, name, args }) => [{ id, command, name, args: cleanArgs(args) }],
    'kubb:command:line': ({ id, line }) => [{ id, line: cleanText(line) }],
    'kubb:command:end': ({ id, command, name, args, success, error, ...result }) => [
      {
        id,
        command,
        name,
        args: cleanArgs(args),
        success,
        exitCode: 'exitCode' in result ? result.exitCode : undefined,
        error: error ? { message: cleanText(error.message), stack: debugStack(error) } : undefined,
      },
    ],
  }
}

/**
 * Turns a Kubb hook's live context into a JSON-safe `GenerationEvent`. The Kubb Studio stream sends the events, and
 * the CLI feeds them to a `Timeline`, so both read the same facts. Every text a plugin or child process wrote has its
 * terminal escape codes stripped, and the project root is cut from the paths in messages and command arguments.
 */
class EventSerializer {
  readonly #serializers: Serializers
  readonly #runner: { kubbVersion?: string; capabilities: Array<string> }

  constructor(options: EventSerializerOptions) {
    this.#serializers = createSerializers(options)
    this.#runner = { kubbVersion: options.kubbVersion, capabilities: options.capabilities ?? [] }
  }

  /**
   * The payload of one hook call, under the hook's own name. A `kubb:build:start` or `kubb:generation:start` also sets
   * the project root the later payloads are made relative to.
   *
   * @deprecated Removed in Kubb v6. Use `toEvent`, which names the event as `currentGenerationEventTypes` does.
   */
  serialize<TType extends GenerationHookType>({ type, args }: { type: TType; args: KubbHooks[TType] }): GenerationHookPayloads[TType] {
    return this.#serializers[type](...args)
  }

  /**
   * The event of one hook call, or `null` for a hook that sends none, such as `kubb:lifecycle:start`.
   */
  toEvent<TType extends GenerationHookType>({ type, args }: { type: TType; args: KubbHooks[TType] }): SerializedEvent | null {
    const event = upgradeEvent({ type, data: this.serialize({ type, args }) }) as SerializedEvent | null
    if (event?.type === 'kubb:start') return { type: event.type, data: { ...event.data, ...this.#runner } }

    return event
  }
}

export type { EventSerializer }

/**
 * Creates the serializer for one generation run, or for several in a row.
 *
 * @example
 * ```ts
 * const serializer = createEventSerializer({ debug: true })
 * hooks.hook('kubb:info', (ctx) => send(serializer.toEvent({ type: 'kubb:info', args: [ctx] })))
 * ```
 */
export function createEventSerializer(options: EventSerializerOptions = {}): EventSerializer {
  return new EventSerializer(options)
}
