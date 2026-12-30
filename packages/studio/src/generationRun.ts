import path from 'node:path'
import { type FileChange, forEachChangedFile, hashOf } from '@internals/shared'
import { getErrorMessage, isPathInside, listAllFiles, read, readIfExists, toError } from '@internals/utils'
import {
  type Config,
  createLockfile,
  eventName,
  getInputKind,
  type Hookable,
  type KubbHooks,
  type InputKind,
  type ProblemCode,
  type Run as EventRun,
} from '@kubb/core'
import { RpcTarget } from 'capnweb'
import { version as kubbVersion } from '../package.json'
import { readInstalledExtensions } from './extensions.ts'
import { generate, type GenerationStore, type SourceFiles } from './generations.ts'
import { RunnerMessage, type RunnerPermissions, type ConfigRef, type GenerateInput, type GenerateResult, type KubbEvent, type Run } from './protocol.ts'
import { assertOutputPaths, mergeAdapter, mergeOutput, mergePlugins } from './resolveConfig.ts'
import type { EndRequest } from './runnerEvents.ts'
import type { Session } from './session.ts'

// What Studio may send a managed runner as its spec. Not `file` or `object`: a path would read the container's disk.
export const MANAGED_INPUT_KINDS = new Set<InputKind>(['inline', 'url', 'git'])

/**
 * Whether the adapter reads `input` from disk: a file, or a `url` that is not http(s), such as `C:\spec.yaml`.
 */
export function isFileInput(input: string, kind = getInputKind(input)): boolean {
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

export type GenerationMode = { managed: boolean; permissions: RunnerPermissions; generations: GenerationStore }

export type GenerationContext = {
  options: { root: string; configFile: string; loadConfigs: () => Promise<Array<Config>>; hooks: Hookable<KubbHooks> }
  session: Session
  maxSetMb: number
  // Studio shows the thrown message, and the host logs the same text.
  refuse: (input: { message: string; code?: ProblemCode }) => Promise<never>
  warn: (warning: { message: string }) => void
  endRequest: EndRequest
}

export type GenerationRunTargetOptions<TResult = GenerateResult> = {
  stream: ReadableStream<KubbEvent>
  result: Promise<TResult>
  stop: () => void
}

/** The RPC target of a generation or a build in flight. */
export class GenerationRunTarget<TResult = GenerateResult> extends RpcTarget implements Run<TResult> {
  readonly #run: GenerationRunTargetOptions<TResult>

  constructor(run: GenerationRunTargetOptions<TResult>) {
    super()
    this.#run = run
  }

  async events() {
    return this.#run.stream
  }
  result(): Promise<TResult> {
    return this.#run.result
  }
  async cancel() {
    this.#run.stop()
  }
  // Cap'n Web also calls this when the peer session is torn down, so a dropped socket stops the run.
  [Symbol.dispose]() {
    this.#run.stop()
  }
}

/**
 * The files of a run that wrote nothing, as `kubb generate` would have written them: trimmed, ending in one newline,
 * and without the blank ones. Their hashes then match the files on disk after a run that writes.
 */
function asWritten(files: SourceFiles): SourceFiles {
  return {
    ...files,
    read: async (relative) => {
      const text = (await files.read(relative))?.trim()
      return text ? `${text}\n` : null
    },
  }
}

function pickConfig(configs: Array<Config>, ref: ConfigRef | undefined): Config | undefined {
  if (typeof ref === 'string') return configs.find((config) => config.name === ref)
  if (ref !== undefined && !Number.isSafeInteger(ref)) return undefined
  return configs[ref ?? 0]
}

// Marks the session active before its first `await`, so the caller's busy checks hold in the same tick.
export async function runGeneration({
  input,
  mode,
  run,
  context,
}: {
  input: GenerateInput
  mode: GenerationMode
  run: EventRun
  context: GenerationContext
}): Promise<GenerateResult> {
  const { options, session } = context
  const settled = Promise.withResolvers<void>()
  session.active = { runId: input.run.id, abort: () => run.cancel(new Error('Generation canceled')), settled: settled.promise }

  try {
    return await generateRun({ input, mode, root: options.root, events: run, context })
  } finally {
    session.active = undefined
    settled.resolve()
  }
}

type Merged = Awaited<ReturnType<typeof mergeStudioExtensions>>

type RunOptions = {
  input: GenerateInput
  mode: GenerationMode
  root: string
  events: EventRun
  context: GenerationContext
}

// A managed runner refuses a file path, which would read the container's disk.
function refusedStudioInput({ mode, studioInput }: { mode: GenerationMode; studioInput?: string }): RunnerMessage | undefined {
  if (mode.managed && studioInput !== undefined && (!MANAGED_INPUT_KINDS.has(getInputKind(studioInput)) || isFileInput(studioInput))) {
    return RunnerMessage.MANAGED_INPUT_KIND
  }
  return undefined
}

function mergeStudioExtensions({
  config,
  patch,
  extensions,
  root,
  options,
  events,
}: {
  config: Config
  patch: GenerateInput['config']
  extensions: Awaited<ReturnType<typeof readInstalledExtensions>>
  root: string
  options: GenerationContext['options']
  events: EventRun
}) {
  return Promise.all([
    mergePlugins({ diskPlugins: config.plugins, studioPlugins: patch?.plugins, extensions, root: options.root }).then((merged) => {
      assertOutputPaths({ plugins: merged ?? [], diskPlugins: config.plugins, root, outputPath: config.output.path })
      return merged
    }),
    mergeAdapter({ diskAdapter: config.adapter, studioOptions: patch?.adapter, extensions, root: options.root }),
  ]).catch((caught: unknown) => {
    // Thrown before core runs, so nothing else reports it to the host.
    const error = toError(caught)
    events.emit({ type: eventName.message, data: { level: 'error', message: error.message, stack: error.stack } }, error)
    throw caught
  })
}

// The parsed input and its document are kept only for `readInput` and `readDocument`, which need `allowReadInput`.
async function keepRun({ run, config, files }: { run: RunOptions; config: Config; files: Awaited<ReturnType<typeof generate>> }) {
  const { input, mode, context } = run
  const runId = input.run.id
  const output = await mode.generations.keep({ runId, files: config.output.write === false ? asWritten(files) : files, maxSetMb: context.maxSetMb })
  const inputBytes = await mode.generations.keepInput({ runId, input: mode.permissions.allowReadInput ? files.input : null, maxSetMb: context.maxSetMb })
  if (!output.paths.length && Object.keys(output.hashes).length) {
    context.warn({ message: 'Kept only the hashes of this generation: its output is too large to keep' })
  }
  const documentBytes = await mode.generations.keepDocument({
    runId,
    document: mode.permissions.allowReadInput ? files.document : null,
    maxSetMb: context.maxSetMb,
  })
  await mode.generations.add({ runId, output, inputBytes, documentBytes })
  return output
}

async function hashFiles(files: SourceFiles): Promise<Record<string, string>> {
  const entries = await Promise.all([...files.paths].map(async (relative) => [relative, await files.read(relative)] as const))
  return Object.fromEntries(entries.flatMap(([relative, content]) => (content === null ? [] : [[relative, hashOf(content)]])))
}

function whereWritten({ dryRun, written }: { dryRun: boolean; written: boolean }): string {
  if (dryRun) return 'dry run, nothing written'
  if (written) return 'written to disk'
  return 'not written to the project'
}

function describeRun({ run, config, fromStudio }: { run: RunOptions; config: Config; fromStudio: boolean }): string {
  const pluginCount = config.plugins.length
  const plugins = `${pluginCount} plugin${pluginCount === 1 ? '' : 's'}`
  const where = whereWritten({ dryRun: Boolean(run.input.dryRun), written: config.output.write !== false })
  return `${plugins}, ${where}${fromStudio ? ', from a Studio spec' : ''}`
}

/**
 * What a dry run would change on disk: each generated file against its copy in the project, and with `output.clean`
 * each file of the output directory the run no longer generates.
 */
async function diffWithDisk({
  root,
  config,
  files,
  signal,
}: {
  root: string
  config: Config
  files: SourceFiles
  signal: AbortSignal
}): Promise<Array<FileChange>> {
  const lockfile = await createLockfile({ root })
  const changes: Array<FileChange> = []
  await forEachChangedFile({
    paths: files.paths,
    readAfter: (relative) => files.read(relative),
    readBefore: (relative) => readIfExists(path.resolve(root, relative)),
    lockfile,
    onChange: ({ change }) => {
      changes.push(change)
    },
  })
  const outputDir = path.resolve(root, config.output.path)
  if (config.output.clean && isPathInside(outputDir, root)) {
    for (const key of await listAllFiles(outputDir)) {
      signal.throwIfAborted()
      const relative = path.relative(root, path.resolve(outputDir, key)).replaceAll('\\', '/')
      // `output.clean` empties the whole folder, `node_modules` included, so each file left there counts as deleted.
      if (files.paths.has(relative)) continue
      const lines = (await readIfExists(path.resolve(outputDir, key)))?.trimEnd()
      changes.push({ path: relative, status: 'deleted', additions: 0, deletions: lines ? lines.split('\n').length : 0 })
    }
  }
  return changes.sort((a, b) => Number(a.path > b.path) - Number(a.path < b.path))
}

// A message of the run rather than a `studio:message`, so Studio gets it too.
function warnIgnoredSpec({ input, mode, events }: RunOptions): void {
  if (!input.config?.input || mode.managed) return
  const message = 'Ignored the spec from Studio: generating from a Studio spec is only available to a managed runner'
  events.emit({ type: eventName.message, data: { level: 'warn', message } })
}

function toBuildConfig({
  run,
  config,
  studioInput,
  merged: [plugins, adapter],
}: {
  run: RunOptions
  config: Config
  studioInput?: string
  merged: Merged
}): Config {
  const { input, mode, root } = run
  const output = mergeOutput({ output: config.output, studio: input.config?.output })
  return {
    ...config,
    root,
    input: studioInput ?? config.input,
    // Only a run with `allowWrite` touches the project. A dry run and a run without it keep the text Kubb printed.
    output: mode.permissions.allowWrite && !input.dryRun ? output : { ...output, write: false },
    plugins: plugins ?? config.plugins,
    adapter,
  }
}

function build({ run, configs, config, buildConfig }: { run: RunOptions; configs: Array<Config>; config: Config; buildConfig: Config }) {
  const { input, mode, root, events, context } = run
  // Sharing parses the other entries' specs, which a managed runner must not read from its own disk.
  const buildConfigs = mode.managed ? [buildConfig] : configs.map((entry) => (entry === config ? buildConfig : { ...entry, root }))
  return generate({
    configs: buildConfigs,
    only: buildConfigs.indexOf(buildConfig),
    hooks: context.options.hooks,
    run: events,
    // A dry run must not run a command in the project, so it skips the formatter, linter and post-generate commands.
    allowExec: mode.permissions.allowWrite && mode.permissions.allowExec && !input.dryRun,
    codeIndex: mode.permissions.allowReadInput,
    git: mode.managed ? { publicOnly: true, authorization: input.gitAuth?.authorization } : undefined,
  }).catch(async (error: unknown) => {
    await mode.generations.drop(input.run.id)
    await context.endRequest({ request: 'generate', info: getErrorMessage(error), requestedBy: input.requestedBy, success: false })
    throw error
  })
}

async function generateRun(run: RunOptions): Promise<GenerateResult> {
  const { input, mode, root, context } = run
  const { options } = context
  const patch = input.config
  const studioInput = mode.managed ? patch?.input : undefined
  const refused = refusedStudioInput({ mode, studioInput })
  if (refused) return context.refuse({ message: refused })
  // `changes` describes the generated files on disk, which only `allowRead` shares.
  if (input.dryRun && !mode.permissions.allowRead) return context.refuse({ message: RunnerMessage.READ_NOT_ALLOWED })

  const [configs, extensions] = await Promise.all([options.loadConfigs(), readInstalledExtensions({ root: options.root, source: read(options.configFile) })])
  const config = pickConfig(configs, patch?.config)
  if (!config) return context.refuse({ message: RunnerMessage.CONFIG_ENTRY_NOT_FOUND })
  const merged = await mergeStudioExtensions({ config, patch, extensions, root, options, events: run.events })
  warnIgnoredSpec(run)

  const buildConfig = toBuildConfig({ run, config, studioInput, merged })
  const files = await build({ run, configs, config, buildConfig })
  const changes = input.dryRun ? await diffWithDisk({ root, config: buildConfig, files, signal: run.events.signal }) : undefined
  // A dry run stays out of the kept generations, so the next run still diffs against what was written.
  const output = input.dryRun ? { hashes: await hashFiles(files) } : await keepRun({ run, config: buildConfig, files })
  const info = describeRun({ run, config: buildConfig, fromStudio: studioInput !== undefined })
  await context.endRequest({ request: 'generate', info, requestedBy: input.requestedBy, success: true })

  return {
    status: 'success',
    files: [...files.paths],
    fileCount: files.paths.size,
    hashes: output.hashes,
    ...(files.codeIndex ? { codeIndex: files.codeIndex } : {}),
    ...(changes && { changes }),
    versions: { kubb: kubbVersion, packages: Object.fromEntries([...extensions.values()].map((extension) => [extension.package, extension.version])) },
  }
}
