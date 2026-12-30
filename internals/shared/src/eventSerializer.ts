import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { redactUrls } from '@internals/utils'
import { Diagnostics, getInputKind } from '@kubb/core'
import type { Config, Diagnostic, DiagnosticPosition, KubbHooks } from '@kubb/core'
import type { GenerationHookType, KubbStep, SerializedEvent } from './kubbEvents.ts'
import { relativeStoragePath } from './generation.ts'
import { getInputPath } from './specPosition.ts'

// One converter per published hook. A hook without one fails to compile. `null` sends no event for a hook that says
// nothing the other events do not.
type Converters = { [TType in GenerationHookType]: (...args: KubbHooks[TType]) => SerializedEvent | null }

const stepStart = (step: KubbStep) => (): SerializedEvent => ({ type: 'kubb:step:start', data: { step } })
const stepEnd = (step: KubbStep) => (): SerializedEvent => ({ type: 'kubb:step:end', data: { step } })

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

function createConverters({ debug = false, diagnosticPositions, kubbVersion, capabilities = [] }: EventSerializerOptions): Converters {
  const debugStack = (error: Error | undefined) => (debug && error?.stack ? redactUrls(stripVTControlCharacters(error.stack)) : undefined)
  // The root of the generation in flight, set when it starts.
  let rootPattern: RegExp | undefined
  const setRoot = (root: string) => {
    rootPattern = createRootPattern({ root: path.resolve(root) })
  }
  const relativeToRoot = (text: string) => (rootPattern ? text.replace(rootPattern, (_match, separator?: string) => (separator ? '' : '.')) : text)
  const cleanText = (text: string) => relativeToRoot(stripVTControlCharacters(text))
  const cleanArgs = (args: ReadonlyArray<string> | undefined) => (args ? args.map(relativeToRoot) : undefined)
  const message =
    (level: 'info' | 'success' | 'warn') =>
    ({ message, info }: { message: string; info?: string }): SerializedEvent => ({ type: 'kubb:message', data: { level, message: cleanText(message), info } })

  return {
    'kubb:generation:start': ({ config }) => {
      setRoot(config.root)

      return { type: 'kubb:start', data: { command: 'generate', name: config.name, plugins: config.plugins.length, kubbVersion, capabilities } }
    },
    'kubb:build:start': ({ config, adapter, meta, nodeCounts }) => {
      setRoot(config.root)
      const input = formatInput(config)

      return {
        type: 'kubb:step:end',
        data: {
          step: 'parse',
          config: { name: config.name },
          adapter: { name: adapter.name },
          nodeCounts,
          title: meta?.title && stripVTControlCharacters(meta.title),
          input: input && relativeToRoot(input),
        },
      }
    },
    'kubb:build:end': ({ files, config, outputDir }) => ({
      type: 'kubb:step:end',
      data: {
        step: 'plugins',
        files: files.map((file) => ({ path: relativeStoragePath({ root: config.root, filePath: file.path }), name: file.name })),
        outputDir,
      },
    }),
    'kubb:plugin:start': ({ plugin }) => ({
      type: 'kubb:action:start',
      data: { id: `plugin:${plugin.name}`, kind: 'plugin', step: 'plugins', name: plugin.name },
    }),
    'kubb:plugin:end': ({ plugin, duration, success }) => ({
      type: 'kubb:action:end',
      data: { id: `plugin:${plugin.name}`, kind: 'plugin', step: 'plugins', name: plugin.name, duration, success },
    }),
    'kubb:files:processing:start': ({ files }) => ({ type: 'kubb:step:start', data: { step: 'files', total: files.length } }),
    'kubb:files:processing:update': ({ files }) => ({
      type: 'kubb:step:progress',
      data: {
        step: 'files',
        completed: files.at(-1)?.processed,
        total: files.at(-1)?.total,
        items: files.map(({ file, config }) => relativeStoragePath({ root: config.root, filePath: file.path })),
      },
    }),
    'kubb:files:processing:end': ({ files, unchanged }) => ({
      type: 'kubb:step:end',
      data: { step: 'files', total: files.length, unchanged: unchanged.length },
    }),
    'kubb:format:start': stepStart('format'),
    'kubb:format:end': stepEnd('format'),
    'kubb:lint:start': stepStart('lint'),
    'kubb:lint:end': stepEnd('lint'),
    'kubb:commands:start': stepStart('commands'),
    'kubb:commands:end': stepEnd('commands'),
    'kubb:command:start': ({ id, command, name, args }) => ({ type: 'kubb:action:start', data: { kind: 'command', id, command, name, args: cleanArgs(args) } }),
    'kubb:command:line': ({ id, line }) => ({ type: 'kubb:action:output', data: { id, line: cleanText(line) } }),
    'kubb:command:end': ({ id, command, name, args, success, error, ...result }) => ({
      type: 'kubb:action:end',
      data: {
        kind: 'command',
        id,
        command,
        name,
        args: cleanArgs(args),
        success,
        exitCode: 'exitCode' in result ? result.exitCode : undefined,
        error: error ? { message: cleanText(error.message), stack: debugStack(error) } : undefined,
      },
    }),
    'kubb:info': message('info'),
    'kubb:success': message('success'),
    'kubb:warn': message('warn'),
    'kubb:error': ({ error }) => ({ type: 'kubb:message', data: { level: 'error', message: cleanText(error.message), stack: debugStack(error) } }),
    'kubb:diagnostic': ({ diagnostic }) => ({
      type: 'kubb:diagnostic',
      data: {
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
    }),
    'kubb:generation:summary': ({ duration, fileCount, failedPlugins, status, errors, warnings }) => ({
      type: 'kubb:result',
      data: { duration, fileCount, failedPlugins, status, errors, warnings },
    }),
    // `kubb:generation:summary` follows it and ends the run.
    'kubb:generation:end': () => null,
  }
}

/**
 * Turns a Kubb hook's live context into a JSON-safe `KubbEvent`. The Kubb Studio stream sends the events, and
 * the CLI feeds them to a `Timeline`, so both read the same facts. Every text a plugin or child process wrote has its
 * terminal escape codes stripped, and the project root is cut from the paths in messages and command arguments.
 */
class EventSerializer {
  readonly #converters: Converters

  constructor(options: EventSerializerOptions) {
    this.#converters = createConverters(options)
  }

  /**
   * The event of one hook call, or `null` for a hook that sends none, such as `kubb:generation:end`. A
   * `kubb:build:start` or `kubb:generation:start` also sets the project root the later events are made relative to.
   */
  toEvent<TType extends GenerationHookType>({ type, args }: { type: TType; args: KubbHooks[TType] }): SerializedEvent | null {
    return this.#converters[type](...args)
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
