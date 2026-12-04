import { tmpdir } from 'node:os'
import path from 'node:path'
import { getErrorMessage, isPathInside, mkdtemp, read, rm, toError } from '@internals/utils'
import {
  Diagnostics,
  checkoutGitInput,
  type Config,
  fsStorage,
  getInputKind,
  type Hookable,
  type KubbHooks,
  type InputKind,
  type ProblemCode,
  type Storage,
} from '@kubb/core'
import { RpcTarget } from 'capnweb'
import { readInstalledExtensions } from './extensions.ts'
import { generate, type GenerationStore } from './generations.ts'
import {
  AgentMessage,
  type AgentPermissions,
  type AgentType,
  type ConfigRef,
  type GenerateInput,
  type GenerateResult,
  type GenerationEvent,
  type GenerationRun,
} from './protocol.ts'
import { assertOutputPaths, mergeAdapter, mergeOutput, mergeParsers, mergePlugins, agentHarness } from './resolveConfig.ts'
import { emit, type Session } from './session.ts'

// What Studio may send a managed agent as its spec. Not `file` or `object`: a path would read the container's disk.
export const MANAGED_INPUT_KINDS = new Set<InputKind>(['inline', 'url', 'git'])

/**
 * Whether the adapter reads `input` from disk: a file, or a `url` that is not http(s), such as `C:\spec.yaml`.
 */
export function isFileInput(input: string, kind = getInputKind(input)): boolean {
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

export type GenerationMode = { managed: boolean; agentType: AgentType; permissions: AgentPermissions; generations: GenerationStore }

export type GenerationContext = {
  options: {
    root: string
    configFile: string
    loadConfigs: () => Promise<Array<Config>>
    hooks: Hookable<KubbHooks>
    /**
     * The URL and git inputs Studio saved into the config. Their hosts are not trusted like one the user wrote.
     */
    savedInputs: ReadonlySet<string>
  }
  session: Session
  maxSetMb: number
  // Studio shows the thrown message, and the host logs the same text.
  refuse: (input: { message: string; code?: ProblemCode }) => Promise<never>
  warn: (warning: { message: string }) => Promise<void>
  logCommand: (command: 'generate', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
}

export type GenerationRunTargetOptions = { stream: ReadableStream<GenerationEvent>; result: Promise<GenerateResult>; stop: () => void }

export class GenerationRunTarget extends RpcTarget implements GenerationRun {
  readonly #run: GenerationRunTargetOptions

  constructor(run: GenerationRunTargetOptions) {
    super()
    this.#run = run
  }

  async events() {
    return this.#run.stream
  }
  result() {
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

// Paths stay relative to the project root, so inputs still resolve there.
export function stagingStorage({ root, directory }: { root: string; directory: string }): Storage {
  const storage = fsStorage()
  const target = (key: string) => {
    if (!isPathInside(path.resolve(root, key), root)) throw new Error('Output path escapes the project root')
    const relative = path.relative(root, path.resolve(root, key))
    return path.join(directory, relative)
  }
  return {
    // Named `fs`, since it writes to disk and Kubb runs the output passes only for that name.
    name: 'fs',
    readItem: (key) => storage.readItem(target(key)),
    writeItem: (key, value) => storage.writeItem(target(key), value),
    removeItem: (key) => storage.removeItem(target(key)),
    readKeys: (base) => storage.readKeys(base ? target(base) : directory),
    empty: (base) => (base ? storage.empty(target(base)) : Promise.resolve()),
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
  controller,
  context,
}: {
  input: GenerateInput
  mode: GenerationMode
  controller: AbortController
  context: GenerationContext
}): Promise<GenerateResult> {
  const { options, session } = context
  const settled = Promise.withResolvers<void>()
  session.active = { runId: input.run.id, abort: () => controller.abort(new Error('Generation canceled')), settled: settled.promise }
  let outputRoot: string | undefined

  try {
    if (!mode.permissions.allowWrite) outputRoot = await mkdtemp(path.join(tmpdir(), 'kubb-output-'))
    return await generateRun({ input, mode, root: options.root, outputRoot, signal: controller.signal, context })
  } finally {
    try {
      if (outputRoot) await rm(outputRoot, { recursive: true, force: true })
    } finally {
      session.active = undefined
      settled.resolve()
    }
  }
}

type Checkout = Awaited<ReturnType<typeof checkoutGitInput>>
type Merged = Awaited<ReturnType<typeof mergeStudioExtensions>>

type RunOptions = {
  input: GenerateInput
  mode: GenerationMode
  root: string
  outputRoot?: string
  signal: AbortSignal
  context: GenerationContext
}

// A managed agent refuses a file path, which would read the container's disk.
function refusedStudioInput({ mode, studioInput }: { mode: GenerationMode; studioInput?: string }): AgentMessage | undefined {
  if (mode.managed && studioInput !== undefined && (!MANAGED_INPUT_KINDS.has(getInputKind(studioInput)) || isFileInput(studioInput))) {
    return AgentMessage.MANAGED_INPUT_KIND
  }
  return undefined
}

function mergeStudioExtensions({
  config,
  patch,
  extensions,
  root,
  options,
}: {
  config: Config
  patch: GenerateInput['config']
  extensions: Awaited<ReturnType<typeof readInstalledExtensions>>
  root: string
  options: GenerationContext['options']
}) {
  return Promise.all([
    mergePlugins({ diskPlugins: config.plugins, studioPlugins: patch?.plugins, extensions, root: options.root }).then((merged) => {
      assertOutputPaths({ plugins: merged ?? [], diskPlugins: config.plugins, root, outputPath: config.output.path })
      return merged
    }),
    mergeAdapter({ diskAdapter: config.adapter, studioOptions: patch?.adapter, extensions, root: options.root }),
    mergeParsers({ diskParsers: config.parsers, studioParsers: patch?.parsers, extensions, root: options.root }),
  ]).catch(async (error: unknown) => {
    // Thrown before core runs, so nothing else reports it to the host.
    await emit(options.hooks, 'kubb:error', { error: toError(error) })
    throw error
  })
}

// A URL or git input Studio saved into the config of a project agent. Its name can resolve to a private address
// after the save, so the generation checks the addresses again when it connects.
function isSavedByStudio({ run, config }: { run: RunOptions; config: Config }): boolean {
  return !run.mode.managed && typeof config.input === 'string' && run.context.options.savedInputs.has(config.input)
}

// The input this run fetches on public addresses only: any input of a managed agent, or one Studio saved.
function publicOnlyInput({ run, studioInput, config }: { run: RunOptions; studioInput?: string; config: Config }): Config['input'] | undefined {
  if (run.mode.managed) return studioInput ?? config.input
  return isSavedByStudio({ run, config }) ? config.input : undefined
}

// Such a git input is checked out here rather than by core, so the fetch stays on public addresses.
async function checkoutPublicInput({ run, studioInput, config }: { run: RunOptions; studioInput?: string; config: Config }): Promise<Checkout | undefined> {
  const { input, mode, signal, context } = run
  const publicInput = publicOnlyInput({ run, studioInput, config })
  if (typeof publicInput !== 'string' || getInputKind(publicInput) !== 'git') return undefined
  // Studio's git token is for the repository of a managed agent only.
  const authorization = mode.managed ? input.gitAuth?.authorization : undefined
  return checkoutGitInput(publicInput, signal, { publicOnly: true, authorization }).catch((error: unknown) =>
    context.refuse({ message: getErrorMessage(error), code: Diagnostics.code.gitInputFailed }),
  )
}

// The parsed input is kept only for `readInput`, which needs `allowReadAst`.
async function keepRun({ run, files }: { run: RunOptions; files: Awaited<ReturnType<typeof generate>> }) {
  const { input, mode, context } = run
  const runId = input.run.id
  const output = await mode.generations.keep({ runId, files, maxSetMb: context.maxSetMb })
  const inputBytes = await mode.generations.keepInput({ runId, input: mode.permissions.allowReadAst ? files.input : null, maxSetMb: context.maxSetMb })
  if (!output.paths.length && Object.keys(output.hashes).length) {
    await context.warn({ message: 'Kept only the hashes of this generation: its output is too large to keep' })
  }
  await mode.generations.add({ runId, output, inputBytes })
  return output
}

function describeRun({ mode, pluginCount, fromStudio }: { mode: GenerationMode; pluginCount: number; fromStudio: boolean }): string {
  const plugins = `${pluginCount} plugin${pluginCount === 1 ? '' : 's'}`
  return `${plugins}, ${mode.permissions.allowWrite ? 'written to disk' : 'staged on disk'}${fromStudio ? ', from a Studio spec' : ''}`
}

// A `kubb:warn` rather than `studio:warn`, so the generation's event stream carries it to Studio too.
async function warnIgnoredSpec({ input, mode, context }: RunOptions): Promise<void> {
  if (!input.config?.input || mode.managed) return
  await emit(context.options.hooks, 'kubb:warn', {
    message: 'Ignored the spec from Studio: generating from a Studio spec is only available to a managed agent',
  })
}

function toBuildConfig({
  run,
  config,
  studioInput,
  checkout,
  merged: [plugins, adapter, parsers],
}: {
  run: RunOptions
  config: Config
  studioInput?: string
  checkout?: Checkout
  merged: Merged
}): Config {
  const { input, root, outputRoot } = run
  return {
    ...config,
    root,
    input: checkout?.path ?? studioInput ?? config.input,
    output: mergeOutput({ output: config.output, studio: input.config?.output }),
    storage: outputRoot ? stagingStorage({ root, directory: outputRoot }) : fsStorage(),
    plugins: plugins ?? config.plugins,
    adapter,
    parsers,
  }
}

function build({
  run,
  configs,
  config,
  buildConfig,
  checkout,
}: {
  run: RunOptions
  configs: Array<Config>
  config: Config
  buildConfig: Config
  checkout?: Checkout
}) {
  const { input, mode, root, signal, context } = run
  // Sharing parses the other entries' specs, which a managed agent must not read from its own disk.
  const buildConfigs = mode.managed ? [buildConfig] : configs.map((entry) => (entry === config ? buildConfig : { ...entry, root }))
  return generate({
    configs: buildConfigs,
    only: buildConfigs.indexOf(buildConfig),
    hooks: context.options.hooks,
    signal,
    allowExec: mode.permissions.allowWrite && mode.permissions.allowExec,
    codeIndex: mode.permissions.allowReadAst,
    // Built from the config on disk, so a spec Studio sent gains no trust from it, and neither does one Studio saved.
    harness: agentHarness({
      agentType: mode.agentType,
      root: context.options.root,
      input: isSavedByStudio({ run, config }) ? undefined : config.input,
      security: config.security,
      checkoutDir: checkout?.dir,
    }),
  })
    .catch(async (error: unknown) => {
      await mode.generations.drop(input.run.id)
      await context.logCommand('generate', getErrorMessage(error), input.requestedBy, true)
      throw error
    })
    .finally(() => checkout?.dispose())
}

async function generateRun(run: RunOptions): Promise<GenerateResult> {
  const { input, mode, root, context } = run
  const { options } = context
  const patch = input.config
  const studioInput = mode.managed ? patch?.input : undefined
  const refused = refusedStudioInput({ mode, studioInput })
  if (refused) return context.refuse({ message: refused })

  const [configs, extensions] = await Promise.all([options.loadConfigs(), readInstalledExtensions({ root: options.root, source: read(options.configFile) })])
  const config = pickConfig(configs, patch?.config)
  if (!config) return context.refuse({ message: AgentMessage.CONFIG_ENTRY_NOT_FOUND })
  const merged = await mergeStudioExtensions({ config, patch, extensions, root, options })
  await warnIgnoredSpec(run)

  const checkout = await checkoutPublicInput({ run, studioInput, config })
  const buildConfig = toBuildConfig({ run, config, studioInput, checkout, merged })
  const files = await build({ run, configs, config, buildConfig, checkout })
  const output = await keepRun({ run, files })
  await context.logCommand('generate', describeRun({ mode, pluginCount: buildConfig.plugins.length, fromStudio: studioInput !== undefined }), input.requestedBy)

  return {
    status: 'success',
    files: [...files.paths],
    fileCount: files.paths.size,
    hashes: output.hashes,
    ...(files.codeIndex ? { codeIndex: files.codeIndex } : {}),
  }
}
