import { randomUUID } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'
import { getErrorMessage, read } from '@internals/utils'
import { Diagnostics, cacheStorage, type Config, Hookable, type KubbHooks, type ProblemCode } from '@kubb/core'
import { RpcSession, RpcTarget, type RpcTransport } from 'capnweb'
import { version as kubbVersion } from '../package.json'
import { readConfigFileView, toEntryView } from './configView.ts'
import { saveConfig } from './configSave.ts'
import { signRunnerPayload } from './runnerKey.ts'
import { type ExtensionCommandContext, installExtension, readInstalledExtensions, removeExtension, updateExtensions } from './extensions.ts'
import { type BuildModule, runBuild } from './buildRun.ts'
import { createGenerationStream } from './generationStream.ts'
import { type GenerationMode, GenerationRunTarget, runGeneration } from './generationRun.ts'
import { createGenerationStore, type GenerationStore, listDisk, resolveGenerationLimits } from './generations.ts'
import {
  SOCKET_PATH,
  type RunnerApi,
  RunnerPermission,
  RunnerCloseCode,
  RunnerMessage,
  type RunnerConnectInfo,
  type RunnerPermissions,
  RunnerSignatureContext,
  type RunnerType,
  type BuildInput,
  type BuildResult,
  type BuildRun,
  type ConfigEntryView,
  type ConnectMessagePayload,
  type DiskOutput,
  type GenerateInput,
  type GenerateResult,
  type GenerationRun,
  MAX_CONNECT_CHALLENGE_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_FILES_PER_REQUEST,
  MAX_PAGE_LINES,
  type ReadFilesInput,
  type ReadFilesResult,
  type ReadDocumentInput,
  type ReadDocumentResult,
  type ReadInputInput,
  type ReadInputResult,
  type InstallExtensionInput,
  type InstallExtensionResult,
  type RemoveExtensionInput,
  type RemoveExtensionResult,
  type SaveConfigInput,
  type SaveResult,
  type UpdateExtensionsInput,
  type UpdateExtensionsResult,
} from './protocol.ts'
import { runTool } from './runTool.ts'
import { isStudioConfigPatch } from './resolveConfig.ts'
import { createWebSocketRpc, emit, type OpenRpc, type Session } from './session.ts'
import { defaultStudioUrl, secureUrl } from '@internals/shared'

const HEARTBEAT_INTERVAL_MS = 30_000
// Studio marks a runner offline after its liveness window, so a slower cadence would look dead.
const MAX_HEARTBEAT_INTERVAL_MS = 60_000
// A shorter cadence sends pings back to back, each racing its own timeout.
const MIN_HEARTBEAT_INTERVAL_MS = 1_000
const PING_TIMEOUT_MS = 10_000
// How long Studio has to call connect() once the socket is opened.
const CONNECT_TIMEOUT_MS = 30_000
const MAX_RETRY_DELAY_MS = 30_000
const DISK_SNAPSHOT_MAX_FILES = 10_000
const MAX_REQUESTED_BY_LENGTH = 64

/**
 * Studio closed with {@link RunnerCloseCode.UNAUTHORIZED}. Hosts forget the token and pair again.
 */
export class InvalidRunnerTokenError extends Diagnostics.Error {
  constructor(studioUrl: string) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: `Kubb Studio rejected this runner's token. It expired or was revoked, or the runner was deleted in ${studioUrl}.`,
      help: 'Pair again with `kubb studio pair`.',
    })
    this.name = 'InvalidRunnerTokenError'
  }
}

/**
 * Studio closed with {@link RunnerCloseCode.INCOMPATIBLE}. Only an upgrade helps.
 */
export class IncompatibleRunnerError extends Diagnostics.Error {
  constructor({ studioUrl, detail }: { studioUrl: string; detail?: string }) {
    super({
      code: Diagnostics.code.studioIncompatible,
      severity: 'error',
      message: `Kubb Studio at ${studioUrl} requires a newer runner${detail ? `: ${detail}` : ''}.`,
      help: 'Upgrade kubb or the Kubb runner image.',
    })
    this.name = 'IncompatibleRunnerError'
  }
}

export type StudioConnectedContext = {
  url: string
  runner: RunnerConnectInfo['runner']
  /**
   * @deprecated Nothing replaces it. Removed in Kubb v6.
   */
  organization?: RunnerConnectInfo['organization']
  /**
   * @deprecated Nothing replaces it. Removed in Kubb v6.
   */
  managed?: boolean
  /**
   * @deprecated Kubb signs it for you. Removed in Kubb v6.
   */
  challenge?: string
  /**
   * @deprecated Read `versions.studio`. Removed in Kubb v6.
   */
  studioVersion: string
  /**
   * The Studio, runtime, and host versions, so a host can show a mismatch.
   */
  versions: { studio: string; kubb: string; runner: string }
}

declare global {
  namespace Kubb {
    interface KubbHooksRegistry {
      /**
       * Fired after each handshake, including reconnects.
       *
       * @deprecated Kubb v6 sends it as an event in `events` of `connectRunner()`. Removed in Kubb v6.
       */
      'studio:connected': [ctx: StudioConnectedContext]
      /**
       * The connection ended. `retryDelayMs` is the wait before the next try, left out when Kubb does not connect again.
       *
       * @deprecated Kubb v6 sends it as an event in `events` of `connectRunner()`. Removed in Kubb v6.
       */
      'studio:disconnected': [ctx: { code: number; reason: string; retryDelayMs?: number }]
      /**
       * @deprecated Use `retryDelayMs` of `studio:disconnected`. Removed in Kubb v6.
       */
      'studio:reconnecting': [ctx: { delayMs: number }]
      /**
       * A finished command and what it did, such as `applied 2/3 edits to kubb.config.ts`.
       *
       * @deprecated Kubb v6 sends the event `studio:request:done`, with `request` for `command`, `message` for `info`, and a `status` for `failed`.
       * Removed in Kubb v6.
       */
      'studio:command': [
        ctx: {
          command:
            | 'generate'
            | 'build'
            | 'saveConfig'
            | 'installExtension'
            | 'updateExtensions'
            | 'removeExtension'
            | 'readFiles'
            | 'readInput'
            | 'readDocument'
          info: string
          /**
           * The Studio user who asked for the command, when Studio names one.
           */
          requestedBy?: string
          /**
           * Set when a generation failed. Its diagnostics went out through `kubb:generation:end`.
           */
          failed?: boolean
        },
      ]
      /**
       * A refused or ignored request, with the missing permission so the host can add a remedy.
       *
       * @deprecated Kubb v6 sends the event `studio:message` with a `level`. Removed in Kubb v6.
       */
      'studio:warn': [ctx: { message: string; permission?: RunnerPermission }]
      /**
       * @deprecated Kubb v6 sends the event `studio:message` with a `level`. Removed in Kubb v6.
       */
      'studio:error': [ctx: { error: Error }]
    }
  }
}

export type ConnectRunnerOptions = {
  /**
   * The runner's bearer token, from {@link pairRunner}. A function is read before every socket opens.
   */
  token: string | (() => string | Promise<string>)
  /**
   * The runner key from `generateRunnerKey`, which signs the connect challenge.
   */
  privateKey?: string
  studioUrl?: string
  /**
   * The config path shown in Studio, relative to `root` unless absolute.
   */
  configPath: string
  /**
   * Called for every handshake and every generation, so edits on disk show up. One entry per
   * `defineConfig(...)` entry, and a generation names the one it runs.
   */
  loadConfigs: () => Promise<Array<Config>>
  /**
   * The host's own version, reported to Studio next to the runtime's.
   */
  version: string
  /**
   * The project root generation runs against.
   * @default process.cwd()
   */
  root?: string
  /**
   * What Studio may do in this project. Every permission is off unless granted.
   */
  permissions?: Partial<RunnerPermissions>
  /**
   * The kind of runner the host runs. Studio's `managed` flag also lets Studio send the spec to generate from, as
   * content, a URL or a git file, which this runner then fetches or checks out.
   * @default 'user'
   */
  runnerType?: RunnerType
  /** Loads `@kubb/build` for {@link RunnerApi.build}. Without it the runner refuses builds. */
  loadBuild?: () => Promise<BuildModule>
  /** The CLI entry `installExtension` runs `kubb add` with. Found through the project's `kubb` or `@kubb/cli` dependency when omitted. */
  kubbBin?: string
  /**
   * Receives the `studio:*` hooks and the `kubb:*` hooks of every generation.
   *
   * @deprecated Kubb v6 returns `events` from `connectRunner()` in its place. Removed in Kubb v6.
   */
  hooks?: Hookable<KubbHooks>
  signal?: AbortSignal
  /**
   * Longest wait between reconnect attempts, in milliseconds.
   * @default 30000
   */
  maxRetryDelay?: number
  /**
   * Milliseconds between keep-alive pings, clamped to 1000 to 60000.
   * @default 30000
   */
  heartbeatInterval?: number
  /**
   * Sends error stacks with generation events. Stacks show local paths.
   * @default false
   * @deprecated Kubb v6 sends no error stacks. Removed in Kubb v6.
   */
  debug?: boolean
}

type ResolvedConnectRunnerOptions = Required<Omit<ConnectRunnerOptions, 'signal' | 'kubbBin' | 'privateKey' | 'loadBuild'>> & {
  signal?: AbortSignal
  kubbBin?: string
  loadBuild?: () => Promise<BuildModule>
  privateKey?: string
  permissions: RunnerPermissions
  configFile: string
}

type HostOptions = Omit<ResolvedConnectRunnerOptions, 'token' | 'studioUrl' | 'maxRetryDelay' | 'heartbeatInterval' | 'signal'> & { studioUrl?: string }

export type ServeRunnerOptions = Pick<
  ConnectRunnerOptions,
  'configPath' | 'loadConfigs' | 'version' | 'root' | 'permissions' | 'runnerType' | 'kubbBin' | 'hooks' | 'signal' | 'debug'
> & {
  /** Carries the commands of the one peer this runner serves, such as {@link lineTransport} over a pipe. */
  transport: RpcTransport
}

/** The id of the run a request names, or `undefined` when it names none. */
function runIdOf(input: { run?: { id?: unknown } | null } | null | undefined): string | undefined {
  const id = input?.run?.id
  return typeof id === 'string' && id ? id : undefined
}

function fileRequestProblem(input: ReadFilesInput | null | undefined): RunnerMessage | undefined {
  if (!Array.isArray(input?.paths)) return RunnerMessage.FILE_REQUEST_INVALID
  if (input.paths.length > MAX_FILES_PER_REQUEST) return RunnerMessage.TOO_MANY_FILES
  return isValidPage(input) ? undefined : RunnerMessage.INVALID_PAGE
}

function isValidPage({ cursor, limit }: Pick<ReadFilesInput, 'cursor' | 'limit'>): boolean {
  if (limit === undefined) return cursor === undefined
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) return false
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_PAGE_LINES
}

type RunnerOptions = { options: HostOptions; session: Session }

// Cap'n Web exposes only prototype methods, so the public methods are exactly `RunnerApi`.
class Runner extends RpcTarget implements RunnerApi {
  readonly #options: HostOptions
  readonly #session: Session
  readonly #limits = resolveGenerationLimits()
  #store: GenerationStore | undefined

  constructor({ options, session }: RunnerOptions) {
    super()
    this.#options = options
    this.#session = session
  }

  get #managed(): boolean {
    return this.#options.runnerType === 'managed' || this.#session.info?.managed === true
  }

  // The host's kind, unless Studio's flag narrows it to a managed runner.
  get #runnerType(): RunnerType {
    return this.#managed ? 'managed' : this.#options.runnerType
  }

  get #permissions(): RunnerPermissions {
    return this.#options.permissions
  }

  // Kept in the project cache, so a generation survives a reconnect.
  get #generations(): GenerationStore {
    this.#store ??= createGenerationStore({
      storage: cacheStorage({ root: this.#options.root }),
      maxCount: this.#limits.maxCount,
      maxMb: this.#limits.maxMb,
    })
    return this.#store
  }

  #warn({ message, permission }: { message: string; permission?: RunnerPermission }): Promise<void> {
    return emit(this.#options.hooks, 'studio:warn', { message, permission })
  }

  // Studio shows the thrown message, and the host logs the same text.
  async #refuse({
    message,
    permission,
    code = Diagnostics.code.studioCommandRefused,
  }: {
    message: string
    permission?: RunnerPermission
    code?: ProblemCode
  }): Promise<never> {
    await this.#warn({ message, permission })
    throw new Diagnostics.Error({ code, severity: 'error', message })
  }

  #assertConnected(): void {
    if (!this.#session.info)
      throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Studio must call connect() before any other command' })
  }

  #logCommand(command: KubbHooks['studio:command'][0]['command'], info: string, requestedBy?: string, failed?: boolean): Promise<void> {
    // Another member's display name is printed in this terminal, so it must not carry escape sequences.
    const name =
      typeof requestedBy === 'string'
        ? stripVTControlCharacters(requestedBy)
            .replace(/\p{Cc}/gu, '')
            .slice(0, MAX_REQUESTED_BY_LENGTH)
        : undefined
    return emit(this.#options.hooks, 'studio:command', { command, info, requestedBy: name, failed })
  }

  connect(info: RunnerConnectInfo): Promise<ConnectMessagePayload> {
    return this.#connect(info).catch((error: unknown) => {
      this.#session.info = undefined
      this.#session.closeIfFailed?.()
      throw error
    })
  }

  async #connect(info: RunnerConnectInfo): Promise<ConnectMessagePayload> {
    this.#session.info = info
    const { configPath, root, version, loadConfigs, configFile } = this.#options
    const source = read(configFile)
    const [configs, file, extensions] = await Promise.all([
      loadConfigs(),
      this.#permissions.allowConfigEdit ? readConfigFileView({ source, configFile, warn: (warning) => this.#warn(warning) }) : undefined,
      readInstalledExtensions({ root, source }),
    ])
    // Copied through JSON: Cap'n Web would otherwise pass every function in the options as a stub
    // Studio could call, running the user's config code in this process.
    const entries: Array<ConfigEntryView> = []
    for (const config of configs) {
      const disk = await this.#readDiskOutput(config).catch(async (error: unknown) => {
        await this.#warn({ message: `Could not read the output directory: ${getErrorMessage(error)}` })
        return undefined
      })
      entries.push({ ...toEntryView(config, extensions), ...(disk && { disk }) })
    }
    this.#session.connected.resolve(info)
    const { privateKey } = this.#options
    const { challenge } = info
    const signature =
      privateKey && typeof challenge === 'string' && challenge && challenge.length <= MAX_CONNECT_CHALLENGE_LENGTH
        ? signRunnerPayload({ privateKey, context: RunnerSignatureContext.CONNECT, payload: challenge })
        : undefined

    return {
      versions: { kubb: kubbVersion, runner: version },
      root,
      config: { path: configPath, file, extensions: [...extensions.values()], configs: entries },
      permissions: this.#permissions,
      ...(signature && { signature }),
    }
  }

  async #readDiskOutput(config: Config): Promise<DiskOutput | undefined> {
    if (!this.#permissions.allowRead || this.#session.active) return undefined
    const files = await listDisk({ root: this.#options.root, outputPath: config.output.path, maxFiles: DISK_SNAPSHOT_MAX_FILES })
    if (!files) return undefined

    const { runId, output } = await this.#generations.keepInitial(files)
    return { run: { id: runId }, files: output.paths, hashes: output.hashes }
  }

  startGeneration(input: GenerateInput): GenerationRun {
    return this.#track({ input, canceled: 'Generation canceled', run: (run, controller) => this.#runGeneration({ ...input, run }, controller) })
  }

  /** Streams the hook events of one run while `run` works, and closes the stream when it settles. */
  #track<TResult>({
    input,
    canceled,
    run,
  }: {
    input: { run?: { id?: unknown } | null }
    canceled: string
    run: (run: { id: string }, controller: AbortController) => Promise<TResult>
  }): GenerationRunTarget<TResult> {
    // A request that names no run gets an empty id, which the run refuses.
    const runId = runIdOf(input) ?? ''
    const stream = createGenerationStream({ hooks: this.#options.hooks, runId, debug: this.#options.debug })
    const controller = new AbortController()
    const result = run({ id: runId }, controller).then(
      (value) => stream.close().then(() => value),
      (error: unknown) => {
        stream.fail(error)
        throw error
      },
    )
    // A disconnect can reject this after the remote caller disappeared.
    void result.catch(() => {})

    return new GenerationRunTarget({
      stream: stream.stream,
      result,
      stop: () => {
        controller.abort(new Error(canceled))
        stream.fail()
      },
    })
  }

  async #runGeneration(input: GenerateInput, controller: AbortController): Promise<GenerateResult> {
    this.#assertConnected()
    // Checked before the first `await`, so two calls in the same tick can't both pass.
    if (this.#session.closed) throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Connection is closed' })
    // The run id becomes a key for the kept output, so a malformed one is refused before any work.
    if (!input.run.id) return this.#refuse({ message: RunnerMessage.RUN_REQUIRED })
    if (input.config !== undefined && !isStudioConfigPatch(input.config)) return this.#refuse({ message: RunnerMessage.CONFIG_PATCH_INVALID })
    if (this.#session.active) return this.#refuse({ message: RunnerMessage.GENERATION_IN_PROGRESS })
    if (this.#session.install) return this.#refuse({ message: RunnerMessage.INSTALL_IN_PROGRESS })
    if (this.#session.saving) return this.#refuse({ message: RunnerMessage.SAVE_IN_PROGRESS })
    // Read once, so a `connect()` during the run cannot change its mode.
    const mode: GenerationMode = {
      managed: this.#managed,
      runnerType: this.#runnerType,
      permissions: this.#permissions,
      generations: this.#generations,
    }
    return runGeneration({
      input,
      mode,
      controller,
      context: {
        options: this.#options,
        session: this.#session,
        maxSetMb: this.#limits.maxMb,
        refuse: (refusal) => this.#refuse(refusal),
        warn: (warning) => this.#warn(warning),
        logCommand: (...args) => this.#logCommand(...args),
      },
    })
  }

  build(input: BuildInput): BuildRun {
    return this.#track({ input, canceled: 'Build canceled', run: (run, controller) => this.#runBuild({ ...input, run }, controller) })
  }

  async #runBuild(input: BuildInput, controller: AbortController): Promise<BuildResult> {
    this.#assertConnected()
    if (this.#session.closed) throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Connection is closed' })
    return runBuild({
      input,
      controller,
      context: {
        options: this.#options,
        session: this.#session,
        permissions: this.#permissions,
        refuse: (refusal) => this.#refuse(refusal),
        logCommand: (...args) => this.#logCommand(...args),
      },
    })
  }

  async saveConfig(input: SaveConfigInput): Promise<SaveResult> {
    this.#assertConnected()
    const { root, configFile, configPath, hooks } = this.#options
    return saveConfig({
      input,
      context: {
        root,
        configFile,
        configPath,
        hooks,
        session: this.#session,
        permissions: () => this.#permissions,
        managed: () => this.#managed,
        busy: () => this.#busy(),
        warn: (warning) => this.#warn(warning),
        logCommand: (...args) => this.#logCommand(...args),
      },
    })
  }

  async installExtension(input: InstallExtensionInput): Promise<InstallExtensionResult> {
    this.#assertConnected()
    return installExtension(input, this.#extensionContext())
  }

  async updateExtensions(input: UpdateExtensionsInput): Promise<UpdateExtensionsResult> {
    this.#assertConnected()
    return updateExtensions(input, this.#extensionContext())
  }

  async removeExtension(input: RemoveExtensionInput): Promise<RemoveExtensionResult> {
    this.#assertConnected()
    return removeExtension(input, this.#extensionContext())
  }

  #extensionContext(): ExtensionCommandContext {
    const { root, configFile, kubbBin } = this.#options
    return {
      root,
      configFile,
      kubbBin,
      permissions: this.#permissions,
      busy: () => this.#busy(),
      warn: (warning) => this.#warn(warning),
      logCommand: (...args) => this.#logCommand(...args),
      runKubb: (args) => this.#runKubb(args),
    }
  }

  // Gives the same message for every command, so Studio matches one refusal per condition.
  #busy(): RunnerMessage | undefined {
    if (this.#session.active) return RunnerMessage.GENERATION_IN_PROGRESS
    if (this.#session.install) return RunnerMessage.INSTALL_IN_PROGRESS
    if (this.#session.saving) return RunnerMessage.SAVE_IN_PROGRESS
    return undefined
  }

  /** Runs `kubb` in the project while holding off saves and generations, and ends it when the socket closes. */
  async #runKubb({ bin, args }: { bin: string; args: Array<string> }) {
    const controller = new AbortController()
    const settled = Promise.withResolvers<void>()
    this.#session.install = { abort: () => controller.abort(), settled: settled.promise }
    try {
      return await runTool({ label: `kubb ${args[0]}`, command: process.execPath, args: [bin, ...args], cwd: this.#options.root, signal: controller.signal })
    } finally {
      this.#session.install = undefined
      settled.resolve()
    }
  }

  /** Resolves the kept run a read of the parsed spec asks for. Refused without `allowReadInput`. */
  async #keptRun(input: ReadInputInput | ReadDocumentInput) {
    this.#assertConnected()
    if (!this.#permissions.allowReadInput) return this.#refuse({ message: RunnerMessage.READ_INPUT_NOT_ALLOWED, permission: RunnerPermission.READ_INPUT })
    const runId = runIdOf(input)
    if (!runId) return this.#refuse({ message: RunnerMessage.RUN_REQUIRED })

    const generation = await this.#generations.get(runId)
    if (!generation) return this.#refuse({ message: RunnerMessage.GENERATION_GONE })
    return { runId, generation }
  }

  /**
   * Returns the Kubb AST a kept run parsed its spec into. Refused without `allowReadInput`.
   */
  async readInput(input: ReadInputInput): Promise<ReadInputResult> {
    const { runId, generation } = await this.#keptRun(input)
    // A rerun can leave an earlier run's input on disk, so trust only what this run kept.
    const kept = generation.inputBytes ? await this.#generations.readInput(runId) : undefined
    if (!kept) return this.#refuse({ message: RunnerMessage.NO_INPUT })
    await this.#logCommand('readInput', 'read the API input')

    return { input: kept }
  }

  /** Returns the document a kept run generated from, such as the bundled OpenAPI document. Refused without `allowReadInput`. */
  async readDocument(input: ReadDocumentInput): Promise<ReadDocumentResult> {
    const { runId, generation } = await this.#keptRun(input)
    if ((generation.documentBytes ?? 0) > MAX_DOCUMENT_BYTES) return this.#refuse({ message: RunnerMessage.DOCUMENT_TOO_LARGE })
    const kept = generation.documentBytes ? await this.#generations.readDocument(runId) : undefined
    if (!kept) return this.#refuse({ message: RunnerMessage.NO_DOCUMENT })
    await this.#logCommand('readDocument', 'read the API document')

    return { document: kept }
  }

  /**
   * Returns the requested files of a kept run, one page of lines at a time. Refused without `allowRead`.
   */
  async readFiles(input: ReadFilesInput): Promise<ReadFilesResult> {
    this.#assertConnected()
    if (!this.#permissions.allowRead) return this.#refuse({ message: RunnerMessage.READ_NOT_ALLOWED, permission: RunnerPermission.READ })
    const runId = runIdOf(input)
    if (!runId) return this.#refuse({ message: RunnerMessage.FILE_REQUEST_INVALID })
    const problem = fileRequestProblem(input)
    if (problem) return this.#refuse({ message: problem })
    const { paths } = input

    const generation = await this.#generations.get(runId)
    if (!generation) return this.#refuse({ message: RunnerMessage.GENERATION_GONE })

    // Only paths the set holds are read, never an arbitrary path.
    const result = await this.#generations.read({ generation, paths, cursor: input.cursor, limit: input.limit })
    await this.#logCommand('readFiles', `read ${Object.keys(result.files).length}/${paths.length} requested file${paths.length === 1 ? '' : 's'}`)

    return result
  }
}

async function runSession({ options, openRpc, url, instanceId }: { options: ResolvedConnectRunnerOptions; openRpc: OpenRpc; url: URL; instanceId: string }) {
  const { hooks, signal, heartbeatInterval, studioUrl, version } = options
  const token = typeof options.token === 'function' ? await options.token() : options.token
  if (signal?.aborted) return { code: 1000, reason: '', connected: false }
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  const runner = new Runner({ options, session })
  const rpc = openRpc({ url, token, instanceId, runner })
  signal?.addEventListener('abort', rpc.close, { once: true })
  // Cleared by the heartbeat once Studio calls connect(), which can take a while to load the config.
  let timer: ReturnType<typeof setTimeout> | undefined
  void rpc.opened.then(() => {
    if (session.closed || session.info) return
    timer = setTimeout(() => {
      if (session.info) session.closeIfFailed = rpc.close
      else rpc.close()
    }, CONNECT_TIMEOUT_MS)
  })

  // Races each ping against a deadline, so a half-open socket can't hang it forever.
  const heartbeat = async (): Promise<void> => {
    let deadline: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<boolean>((resolve) => (deadline = setTimeout(resolve, PING_TIMEOUT_MS, true)))
    const failed = await Promise.race([
      Promise.resolve(rpc.studio.ping()).then(
        () => false,
        () => true,
      ),
      timedOut,
    ])
    clearTimeout(deadline)
    if (failed) return rpc.close()
    if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
  }

  void session.connected.promise.then(
    async (info) => {
      clearTimeout(timer)
      // Connected, so a later failed connect() is Studio's retry, not a missed deadline.
      session.closeIfFailed = undefined
      await emit(hooks, 'studio:connected', { ...info, url: studioUrl, versions: { studio: info.studioVersion, kubb: kubbVersion, runner: version } })
      if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
    },
    () => {},
  )

  const close = await rpc.closed
  clearTimeout(timer)
  signal?.removeEventListener('abort', rpc.close)
  await endSession({ session, hooks })

  return { ...close, connected: session.info !== undefined }
}

async function endSession({ session, hooks }: { session: Session; hooks: Hookable<KubbHooks> }): Promise<void> {
  session.closed = true
  session.connected.reject(new Error('The socket closed before Studio called connect()'))
  // Captured and aborted before the warning, so a slow listener neither keeps the run going nor
  // sees it finish and clear `session.active` first.
  const active = session.active
  if (active) {
    active.abort()
    await emit(hooks, 'studio:warn', { message: 'Canceled the running generation: the connection to Kubb Studio closed' })
  }
  await active?.settled
  session.install?.abort()
  await session.install?.settled
}

const NO_PERMISSIONS: RunnerPermissions = {
  allowWrite: false,
  allowConfigEdit: false,
  allowAdd: false,
  allowUpdate: false,
  allowRemove: false,
  allowInputEdit: false,
  allowExec: false,
  allowRead: false,
  allowReadInput: false,
}

// Fills in the defaults of `options` for one connection.
function resolveConnectOptions(options: ConnectRunnerOptions): ResolvedConnectRunnerOptions {
  const root = options.root ?? process.cwd()

  return {
    ...options,
    studioUrl: options.studioUrl ?? defaultStudioUrl,
    root,
    runnerType: options.runnerType ?? 'user',
    configFile: path.resolve(root, options.configPath),
    permissions: { ...NO_PERMISSIONS, ...options.permissions },
    hooks: options.hooks ?? new Hookable<KubbHooks>(),
    maxRetryDelay: options.maxRetryDelay ?? MAX_RETRY_DELAY_MS,
    heartbeatInterval: Math.min(Math.max(options.heartbeatInterval ?? HEARTBEAT_INTERVAL_MS, MIN_HEARTBEAT_INTERVAL_MS), MAX_HEARTBEAT_INTERVAL_MS),
    debug: options.debug ?? false,
  }
}

/**
 * The connection loop with a swappable transport. {@link connectRunner} passes a real WebSocket.
 */
export async function runConnection({ options, openRpc }: { options: ConnectRunnerOptions; openRpc: OpenRpc }): Promise<void> {
  const resolved = resolveConnectOptions(options)
  const { studioUrl, hooks, signal, maxRetryDelay } = resolved
  const url = secureUrl({ studioUrl, path: SOCKET_PATH, socket: true })
  // One per call, so a reconnect is the same process to Studio and a restart is a new one.
  const instanceId = randomUUID()
  let attempt = 0

  while (!signal?.aborted) {
    const { code, reason, connected } = await runSession({ options: resolved, openRpc, url, instanceId })
    if (signal?.aborted) return

    // Each of Studio's own close codes is final: it refused this runner, another process took over, or someone stopped it.
    const final = Object.values<number>(RunnerCloseCode).includes(code)
    // Reset only once Studio called connect(), so a socket that opens and closes again backs off.
    if (connected) attempt = 0
    const retryDelayMs = final ? undefined : Math.round(Math.random() * Math.min(1_000 * 2 ** Math.min(attempt++, 16), maxRetryDelay))
    await emit(hooks, 'studio:disconnected', { code, reason, retryDelayMs })

    if (code === RunnerCloseCode.UNAUTHORIZED) throw new InvalidRunnerTokenError(studioUrl)
    if (code === RunnerCloseCode.INCOMPATIBLE) throw new IncompatibleRunnerError({ studioUrl, detail: reason })
    if (retryDelayMs === undefined) return

    await emit(hooks, 'studio:reconnecting', { delayMs: retryDelayMs })
    await delay(retryDelayMs, undefined, { signal }).catch(() => {})
  }
}

/**
 * Connects this project to Kubb Studio and serves its commands until `signal` aborts. Reconnects
 * with jittered backoff, and resolves when another process of the runner takes over or someone stops it from Studio. Rejects with
 * {@link InvalidRunnerTokenError} so the host can pair again, or {@link IncompatibleRunnerError}.
 *
 * @example
 * ```ts
 * const hooks = new Hookable<KubbHooks>()
 * hooks.hook('studio:connected', ({ runner }) => console.log(`Connected as ${runner.slug}`))
 *
 * await connectRunner({ token, configPath: 'kubb.config.ts', loadConfigs, version: '1.0.0', hooks, signal })
 * ```
 */
export function connectRunner(options: ConnectRunnerOptions): Promise<void> {
  return runConnection({ options, openRpc: createWebSocketRpc })
}

/**
 * Serves this project's runner commands to one peer over `transport` until it closes or `signal` aborts, with no
 * pairing, token, heartbeat or reconnect. The peer calls `connect()` first, as Studio does.
 */
export async function serveRunner({ transport, signal, ...options }: ServeRunnerOptions): Promise<void> {
  if (signal?.aborted) return
  const root = options.root ?? process.cwd()
  const hooks = options.hooks ?? new Hookable<KubbHooks>()
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  // Nothing here waits for the handshake, so its rejection when the peer leaves first is expected.
  session.connected.promise.catch(() => {})
  const runner = new Runner({
    session,
    options: {
      ...options,
      root,
      hooks,
      runnerType: options.runnerType ?? 'user',
      configFile: path.resolve(root, options.configPath),
      permissions: { ...NO_PERMISSIONS, ...options.permissions },
      debug: options.debug ?? false,
    },
  })
  const peer = new RpcSession(transport, runner).getRemoteMain()
  const closed = Promise.withResolvers<void>()
  // Disposing the main stub shuts the session down, which aborts the transport.
  const stop = () => peer[Symbol.dispose]()
  peer.onRpcBroken(() => closed.resolve())
  signal?.addEventListener('abort', stop, { once: true })

  await closed.promise
  signal?.removeEventListener('abort', stop)
  await endSession({ session, hooks })
}
