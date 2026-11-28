import { tmpdir } from 'node:os'
import path from 'node:path'
import { getErrorMessage, isPathInside, mkdtemp, read, rm, toError } from '@internals/utils'
import {
  Diagnostics,
  checkoutGitInput,
  type Config,
  createPublicFetch,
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

/** Whether the adapter reads `input` from disk: a file, or a `url` that is not http(s), such as `C:\spec.yaml`. */
export function isFileInput(input: string, kind = getInputKind(input)): boolean {
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

// The mode a generation runs in, read once when it starts.
export type GenerationMode = { sandbox: boolean; managed: boolean; agentType: AgentType; permissions: AgentPermissions; generations: GenerationStore }

/** What a generation reads from the agent. */
export type GenerationContext = {
  // The fields of the agent's options a run reads, typed here so this module does not import connect.ts.
  options: { root: string; configFile: string; loadConfigs: () => Promise<Array<Config>>; hooks: Hookable<KubbHooks> }
  session: Session
  /** The size cap, in MB, of one kept output set. */
  maxSetMb: number
  // Studio shows the thrown message, and the host logs the same text.
  refuse: (input: { message: string; code?: ProblemCode }) => Promise<never>
  warn: (warning: { message: string }) => Promise<void>
  logCommand: (command: 'generate', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
}

type GenerationRunTargetOptions = { stream: ReadableStream<GenerationEvent>; result: Promise<GenerateResult>; stop: () => void }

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

/**
 * Maps generated paths into a temporary directory while keeping the project root for input resolution.
 */
function stagingStorage({ root, directory }: { root: string; directory: string }): Storage {
  const storage = fsStorage()
  const target = (key: string) => {
    if (!isPathInside(path.resolve(root, key), root)) throw new Error('Output path escapes the project root')
    const relative = path.relative(root, path.resolve(root, key))
    return path.join(directory, relative)
  }
  return {
    name: 'staging',
    writesToDisk: true,
    readItem: (key) => storage.readItem(target(key)),
    writeItem: (key, value) => storage.writeItem(target(key), value),
    removeItem: (key) => storage.removeItem(target(key)),
    readKeys: (base) => storage.readKeys(base ? target(base) : directory),
    empty: (base) => (base ? storage.empty(target(base)) : Promise.resolve()),
  }
}

/** The entry Studio named by position or `name`, else the first. `undefined` for one the file does not have. */
function pickConfig(configs: Array<Config>, ref: ConfigRef | undefined): Config | undefined {
  if (typeof ref === 'string') return configs.find((config) => config.name === ref)
  if (ref !== undefined && !Number.isSafeInteger(ref)) return undefined
  return configs[ref ?? 0]
}

/**
 * Keeps a job's output and permitted parsed input, then cleans up its temporary generation directories.
 * Marks the session active before its first `await`, so the caller's busy checks hold in the same tick.
 */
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
    if (root !== options.root) {
      await Promise.all([rm(root, { recursive: true, force: true }), rm(resolveCacheDir(root), { recursive: true, force: true })]).catch(() => {})
    }
    if (outputRoot) await rm(outputRoot, { recursive: true, force: true })
    session.active = undefined
    settled.resolve()
  }
}

/**
 * Merges Studio's config over the project config and confines generation to the configured output folder.
 */
async function generateJob({
  input,
  mode,
  root,
  outputRoot,
  signal,
  context,
}: {
  input: GenerateInput
  mode: GenerationMode
  root: string
  outputRoot?: string
  signal: AbortSignal
  context: GenerationContext
}): Promise<GenerateResult> {
  const { options } = context
  const { jobId, config: patch } = input
  // A sandbox has no spec on disk, so it only ever generates from the content Studio sends. A path
  // or URL would make it read host files or fetch internal addresses on behalf of any tenant.
  const studioInput = mode.sandbox || mode.managed ? patch?.input : undefined
  if (mode.sandbox && (typeof studioInput !== 'string' || !studioInput.trim() || getInputKind(studioInput) !== 'inline')) {
    return context.refuse({ message: AgentMessage.SANDBOX_INPUT_ONLY })
  }
  // Studio may point a managed agent at a URL or a git file, and it falls back to its config's input without one. A file path would read the container's disk.
  if (mode.managed && studioInput !== undefined && (!MANAGED_INPUT_KINDS.has(getInputKind(studioInput)) || isFileInput(studioInput))) {
    return context.refuse({ message: AgentMessage.MANAGED_INPUT_KIND })
  }

  const [configs, extensions] = await Promise.all([options.loadConfigs(), readInstalledExtensions({ root: options.root, source: read(options.configFile) })])
  const config = pickConfig(configs, patch?.config)
  if (!config) return context.refuse({ message: AgentMessage.CONFIG_ENTRY_NOT_FOUND })
  const [plugins, adapter, parsers] = await Promise.all([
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

  const activePlugins = plugins ?? config.plugins

  if (patch?.input && !mode.sandbox && !mode.managed) {
    // A `kubb:warn` rather than `studio:warn`, so the generation's event stream carries it to Studio too.
    await emit(options.hooks, 'kubb:warn', {
      message: 'Ignored the spec from Studio: generating from a Studio spec is only available to a sandbox or managed agent',
    })
  }

  // A managed agent checks out any git input itself, the config's too, so the fetch stays on public addresses.
  const managedInput = mode.managed ? (studioInput ?? config.input) : undefined
  const checkout =
    typeof managedInput === 'string' && getInputKind(managedInput) === 'git'
      ? await checkoutGitInput(managedInput, signal, { publicOnly: true, authorization: input.gitAuth?.authorization }).catch((error: unknown) =>
          context.refuse({ message: getErrorMessage(error), code: Diagnostics.code.gitInputFailed }),
        )
      : undefined
  const buildConfig: Config = {
    ...config,
    root,
    input: checkout?.path ?? studioInput ?? config.input,
    output: mergeOutput({ output: config.output, studio: patch?.output }),
    storage: outputRoot ? stagingStorage({ root, directory: outputRoot }) : fsStorage(),
    plugins: activePlugins,
    adapter,
    parsers,
  }
  // Sharing parses the other entries' specs, which a sandbox or managed agent must not read from its own disk.
  const buildConfigs = mode.sandbox || mode.managed ? [buildConfig] : configs.map((entry) => (entry === config ? buildConfig : { ...entry, root }))
  const files = await generate({
    configs: buildConfigs,
    only: buildConfigs.indexOf(buildConfig),
    hooks: options.hooks,
    signal,
    allowExec: mode.permissions.allowWrite && mode.permissions.allowExec,
    // Only `allowReadAst` sends the code index, so every other generation skips building it.
    codeIndex: mode.permissions.allowReadAst,
    fileRefs: resolveFileRefs({
      agentType: mode.agentType,
      allowFileRefs: mode.permissions.allowFileRefs,
      root: options.root,
      input: config.input,
      checkoutDir: checkout?.dir,
    }),
    // The adapter fetches the URL and every `$ref` in it, so a shared or hosted agent limits that fetch to public addresses.
    // Only this generation gets it: the global `fetch`, which the token refresh uses, stays as it is.
    fetch: mode.sandbox || mode.managed ? createPublicFetch() : undefined,
  })
    .catch(async (error: unknown) => {
      await mode.generations.drop(jobId)
      await context.logCommand('generate', getErrorMessage(error), input.requestedBy, true)
      throw error
    })
    .finally(() => checkout?.dispose())

  const output = await mode.generations.keep({ jobId, files, maxSetMb: context.maxSetMb })
  // Only `readInput` reads it, which needs `allowReadAst`.
  const inputBytes = await mode.generations.keepInput({ jobId, input: mode.permissions.allowReadAst ? files.input : null, maxSetMb: context.maxSetMb })
  if (!output.paths.length && Object.keys(output.hashes).length) {
    await context.warn({ message: 'Kept only the hashes of this generation: its output is too large to keep' })
  }
  await mode.generations.add({ jobId, output, inputBytes })
  await context.logCommand(
    'generate',
    `${activePlugins.length} plugin${activePlugins.length === 1 ? '' : 's'}, ${mode.permissions.allowWrite ? 'written to disk' : 'staged on disk'}${studioInput !== undefined ? ', from a Studio spec' : ''}`,
    input.requestedBy,
  )

  return {
    status: 'success',
    files: [...files.paths],
    fileCount: files.paths.size,
    hashes: output.hashes,
    // Names, pointers and paths of the spec, so it needs the same permission as the parsed spec.
    ...(files.codeIndex ? { codeIndex: files.codeIndex } : {}),
  }
}
