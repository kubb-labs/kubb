import { tmpdir } from 'node:os'
import path from 'node:path'
import { createPublicFetch, getErrorMessage, isPathInside, mkdtemp, read, rm, toError } from '@internals/utils'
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
  resolveCacheDir,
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
import { assertOutputPaths, mergeAdapter, mergeOutput, mergeParsers, mergePlugins, resolveFileRefs } from './resolveConfig.ts'
import { emit, type Session } from './session.ts'

// What Studio may send a managed agent as its spec. Not `file` or `object`: a path would read the container's disk.
export const MANAGED_INPUT_KINDS = new Set<InputKind>(['inline', 'url', 'git'])

/**
 * Whether the adapter reads `input` from disk: a file, or a `url` that is not http(s), such as `C:\spec.yaml`.
 */
export function isFileInput(input: string, kind = getInputKind(input)): boolean {
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

export type GenerationMode = { sandbox: boolean; managed: boolean; agentType: AgentType; permissions: AgentPermissions; generations: GenerationStore }

export type GenerationContext = {
  options: { root: string; configFile: string; loadConfigs: () => Promise<Array<Config>>; hooks: Hookable<KubbHooks> }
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
function stagingStorage({ root, directory }: { root: string; directory: string }): Storage {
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
  session.active = { jobId: input.jobId, abort: () => controller.abort(new Error('Generation canceled')), settled: settled.promise }
  let root = options.root
  let outputRoot: string | undefined

  try {
    // Kubb keys its manifest cache by root, so sandbox tenants sharing one root would read each other's.
    if (mode.sandbox) root = await mkdtemp(path.join(tmpdir(), 'kubb-job-'))
    if (!mode.sandbox && !mode.permissions.allowWrite) outputRoot = await mkdtemp(path.join(tmpdir(), 'kubb-output-'))
    return await generateJob({ input, mode, root, outputRoot, signal: controller.signal, context })
  } finally {
    try {
      if (root !== options.root) {
        await Promise.all([rm(root, { recursive: true, force: true }), rm(resolveCacheDir(root), { recursive: true, force: true })]).catch(() => {})
      }
      if (outputRoot) await rm(outputRoot, { recursive: true, force: true })
    } finally {
      session.active = undefined
      settled.resolve()
    }
  }
}

type JobOptions = {
  input: GenerateInput
  mode: GenerationMode
  root: string
  outputRoot?: string
  signal: AbortSignal
  context: GenerationContext
}

// A sandbox only generates from content Studio sends, and a managed agent refuses a file path: either would read host files.
function refusedStudioInput({ mode, studioInput }: { mode: GenerationMode; studioInput?: string }): AgentMessage | undefined {
  if (mode.sandbox && (typeof studioInput !== 'string' || !studioInput.trim() || getInputKind(studioInput) !== 'inline')) {
    return AgentMessage.SANDBOX_INPUT_ONLY
  }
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

// A managed agent checks out any git input itself, the config's too, so the fetch stays on public addresses.
async function checkoutManagedInput({ job, studioInput, config }: { job: JobOptions; studioInput?: string; config: Config }): Promise<Checkout | undefined> {
  const { input, mode, signal, context } = job
  const managedInput = mode.managed ? (studioInput ?? config.input) : undefined
  if (typeof managedInput !== 'string' || getInputKind(managedInput) !== 'git') return undefined
  return checkoutGitInput(managedInput, signal, { publicOnly: true, authorization: input.gitAuth?.authorization }).catch((error: unknown) =>
    context.refuse({ message: getErrorMessage(error), code: Diagnostics.code.gitInputFailed }),
  )
}

// The parsed input is kept only for `readInput`, which needs `allowReadAst`.
async function keepJob({ job, files }: { job: JobOptions; files: Awaited<ReturnType<typeof generate>> }) {
  const { input, mode, context } = job
  const { jobId } = input
  const output = await mode.generations.keep({ jobId, files, maxSetMb: context.maxSetMb })
  const inputBytes = await mode.generations.keepInput({ jobId, input: mode.permissions.allowReadAst ? files.input : null, maxSetMb: context.maxSetMb })
  if (!output.paths.length && Object.keys(output.hashes).length) {
    await context.warn({ message: 'Kept only the hashes of this generation: its output is too large to keep' })
  }
  await mode.generations.add({ jobId, output, inputBytes })
  return output
}

function describeJob({ mode, pluginCount, fromStudio }: { mode: GenerationMode; pluginCount: number; fromStudio: boolean }): string {
  const plugins = `${pluginCount} plugin${pluginCount === 1 ? '' : 's'}`
  return `${plugins}, ${mode.permissions.allowWrite ? 'written to disk' : 'staged on disk'}${fromStudio ? ', from a Studio spec' : ''}`
}

type Checkout = Awaited<ReturnType<typeof checkoutGitInput>>
type Merged = Awaited<ReturnType<typeof mergeStudioExtensions>>

// A `kubb:warn` rather than `studio:warn`, so the generation's event stream carries it to Studio too.
async function warnIgnoredSpec({ input, mode, context }: JobOptions): Promise<void> {
  if (!input.config?.input || mode.sandbox || mode.managed) return
  await emit(context.options.hooks, 'kubb:warn', {
    message: 'Ignored the spec from Studio: generating from a Studio spec is only available to a sandbox or managed agent',
  })
}

function toBuildConfig({
  job,
  config,
  studioInput,
  checkout,
  merged: [plugins, adapter, parsers],
}: {
  job: JobOptions
  config: Config
  studioInput?: string
  checkout?: Checkout
  merged: Merged
}): Config {
  const { input, root, outputRoot } = job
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
  job,
  configs,
  config,
  buildConfig,
  checkout,
}: {
  job: JobOptions
  configs: Array<Config>
  config: Config
  buildConfig: Config
  checkout?: Checkout
}) {
  const { input, mode, root, signal, context } = job
  const shared = mode.sandbox || mode.managed
  // Sharing parses the other entries' specs, which a sandbox or managed agent must not read from its own disk.
  const buildConfigs = shared ? [buildConfig] : configs.map((entry) => (entry === config ? buildConfig : { ...entry, root }))
  return generate({
    configs: buildConfigs,
    only: buildConfigs.indexOf(buildConfig),
    hooks: context.options.hooks,
    signal,
    allowExec: mode.permissions.allowWrite && mode.permissions.allowExec,
    codeIndex: mode.permissions.allowReadAst,
    fileRefs: resolveFileRefs({
      agentType: mode.agentType,
      allowFileRefs: mode.permissions.allowFileRefs,
      root: context.options.root,
      input: config.input,
      checkoutDir: checkout?.dir,
    }),
    // Only this generation gets the public-only fetch: the global `fetch`, which the token refresh uses, stays as it is.
    fetch: shared ? createPublicFetch() : undefined,
  })
    .catch(async (error: unknown) => {
      await mode.generations.drop(input.jobId)
      await context.logCommand('generate', getErrorMessage(error), input.requestedBy, true)
      throw error
    })
    .finally(() => checkout?.dispose())
}

async function generateJob(job: JobOptions): Promise<GenerateResult> {
  const { input, mode, root, context } = job
  const { options } = context
  const patch = input.config
  const studioInput = mode.sandbox || mode.managed ? patch?.input : undefined
  const refused = refusedStudioInput({ mode, studioInput })
  if (refused) return context.refuse({ message: refused })

  const [configs, extensions] = await Promise.all([options.loadConfigs(), readInstalledExtensions({ root: options.root, source: read(options.configFile) })])
  const config = pickConfig(configs, patch?.config)
  if (!config) return context.refuse({ message: AgentMessage.CONFIG_ENTRY_NOT_FOUND })
  const merged = await mergeStudioExtensions({ config, patch, extensions, root, options })
  await warnIgnoredSpec(job)

  const checkout = await checkoutManagedInput({ job, studioInput, config })
  const buildConfig = toBuildConfig({ job, config, studioInput, checkout, merged })
  const files = await build({ job, configs, config, buildConfig, checkout })
  const output = await keepJob({ job, files })
  await context.logCommand('generate', describeJob({ mode, pluginCount: buildConfig.plugins.length, fromStudio: studioInput !== undefined }), input.requestedBy)

  return {
    status: 'success',
    files: [...files.paths],
    fileCount: files.paths.size,
    hashes: output.hashes,
    ...(files.codeIndex ? { codeIndex: files.codeIndex } : {}),
  }
}
