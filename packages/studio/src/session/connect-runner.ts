import { randomUUID } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'
import { getErrorMessage, nextTurn, read, settled } from '@internals/utils'
import { type Config, createRun, Diagnostics, eventName, type ProblemCode, type Run } from '@kubb/core'
import { RpcSession, RpcTarget, type RpcTransport } from 'capnweb'
import { version as kubbVersion } from '../../package.json'
import { cacheStorage } from '../generation/cache-storage.ts'
import { readConfigFileView, toEntryView } from '../config/config-view.ts'
import { saveConfig } from '../config/config-save.ts'
import { signRunnerPayload } from '../runner/runner-key.ts'
import { IncompatibleRunnerError, InvalidRunnerTokenError } from '../runner/runner-errors.ts'
import '../runner/studio-diagnostics.ts'
import { type ExtensionCommandContext, installExtension, readInstalledExtensions, removeExtension, updateExtensions } from '../config/installed-extensions.ts'
import { type BuildModule, runBuild } from '../generation/run-build.ts'
import { type GenerationMode, GenerationRunTarget, runGeneration } from '../generation/run-generation.ts'
import { GenerationStore, listDisk, resolveGenerationLimits } from '../generation/kept-generations.ts'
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
} from '../protocol.ts'
import { type RunnerConnection, RunnerEvents, type StudioEventPayloads } from '../runner/runner-events.ts'
import { runTool } from '../runner/run-tool.ts'
import { isStudioConfigPatch, withoutAbsentConfigFields } from '../config/resolve-config.ts'
import { createWebSocketRpc, type OpenRpc, type Session } from '../runner/rpc.ts'
import { withoutAbsentFields } from '../runner/absent-fields.ts'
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

export type ConnectRunnerOptions = {
  /**
   * The runner's bearer token, from {@link pairRunner}. A function is read before every socket opens.
   */
  token: string | (() => string | Promise<string>)
  /**
   * The runner key from `generateRunnerKey`, which signs the connect challenge.
   */
  privateKey?: string | undefined
  studioUrl?: string | undefined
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
  root?: string | undefined
  /**
   * What Studio may do in this project. Every permission is off unless granted.
   */
  permissions?: Partial<RunnerPermissions> | undefined
  /**
   * The kind of runner the host runs. Studio's `managed` flag also lets Studio send the spec to generate from, as
   * content, a URL or a git file, which this runner then fetches or checks out.
   * @default 'user'
   */
  runnerType?: RunnerType | undefined
  /** Loads `@kubb/build` for {@link RunnerApi.build}. Without it the runner refuses builds. */
  loadBuild?: (() => Promise<BuildModule>) | undefined
  /** The CLI entry `installExtension` runs `kubb add` with. Found through the project's `kubb` or `@kubb/cli` dependency when omitted. */
  kubbBin?: string | undefined
  /**
   * Called with the run of every generation and build before it starts, to add listeners with `run.on`. `events` on the
   * returned connection reports what happens.
   */
  onRun?: ((run: Run) => void) | undefined
  signal?: AbortSignal | undefined
  /**
   * Longest wait between reconnect attempts, in milliseconds.
   * @default 30000
   */
  maxRetryDelay?: number | undefined
  /**
   * Milliseconds between keep-alive pings, clamped to 1000 to 60000.
   * @default 30000
   */
  heartbeatInterval?: number | undefined
}

type ResolvedConnectRunnerOptions = ConnectRunnerOptions & {
  studioUrl: string
  root: string
  runnerType: RunnerType
  permissions: RunnerPermissions
  maxRetryDelay: number
  heartbeatInterval: number
  configFile: string
}

type HostOptions = Omit<ResolvedConnectRunnerOptions, 'token' | 'studioUrl' | 'maxRetryDelay' | 'heartbeatInterval' | 'signal'> & {
  studioUrl?: string | undefined
}

export type ServeRunnerOptions = Pick<
  ConnectRunnerOptions,
  'configPath' | 'loadConfigs' | 'version' | 'root' | 'permissions' | 'runnerType' | 'kubbBin' | 'onRun' | 'signal'
> & {
  /** Carries the commands of the one peer this runner serves, such as {@link lineTransport} over a pipe. */
  transport: RpcTransport
}

/** The id of the run a request names, or `undefined` when it names none. */
function runIdOf(input: { run?: { id?: unknown } | null } | null | undefined): string | undefined {
  const id = input?.run?.id
  return typeof id === 'string' && id ? id : undefined
}

/** What the peer said about itself, without the optional fields it left empty. `undefined` when it names no runner or Studio version. */
function connectInfoOf(sent: RunnerConnectInfo | null | undefined): RunnerConnectInfo {
  const info = withoutAbsentFields(sent)
  if (typeof info?.runner?.slug !== 'string' || typeof info.studioVersion !== 'string') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioProtocol,
      severity: 'error',
      message: 'The connect() call must name the runner and the Studio version',
    })
  }
  return info
}

function signChallenge({ privateKey, challenge }: { privateKey: string | undefined; challenge: unknown }): string | undefined {
  if (!privateKey || typeof challenge !== 'string' || !challenge || challenge.length > MAX_CONNECT_CHALLENGE_LENGTH) return undefined
  return signRunnerPayload({ privateKey, context: RunnerSignatureContext.CONNECT, payload: challenge })
}

function fileRequestProblem(input: ReadFilesInput): RunnerMessage | undefined {
  if (!Array.isArray(input.paths)) return RunnerMessage.FILE_REQUEST_INVALID
  if (input.paths.length > MAX_FILES_PER_REQUEST) return RunnerMessage.TOO_MANY_FILES
  return isValidPage(input) ? undefined : RunnerMessage.INVALID_PAGE
}

function isValidPage({ cursor, limit }: Pick<ReadFilesInput, 'cursor' | 'limit'>): boolean {
  if (limit === undefined) return cursor === undefined
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) return false
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_PAGE_LINES
}

type RunnerOptions = { options: HostOptions; session: Session; events: RunnerEvents }

// Cap'n Web exposes only prototype methods, so the public methods are exactly `RunnerApi`.
class Runner extends RpcTarget implements RunnerApi {
  readonly #options: HostOptions
  readonly #session: Session
  readonly #events: RunnerEvents
  readonly #limits = resolveGenerationLimits()
  #store: GenerationStore | undefined

  constructor({ options, session, events }: RunnerOptions) {
    super()
    this.#options = options
    this.#session = session
    this.#events = events
  }

  get #managed(): boolean {
    return this.#options.runnerType === 'managed' || this.#session.info?.managed === true
  }

  get #permissions(): RunnerPermissions {
    return this.#options.permissions
  }

  // Kept in the project cache, so a generation survives a reconnect.
  get #generations(): GenerationStore {
    this.#store ??= new GenerationStore({
      storage: cacheStorage({ root: this.#options.root }),
      maxCount: this.#limits.maxCount,
      maxMb: this.#limits.maxMb,
    })
    return this.#store
  }

  #warn({ message, permission }: { message: string; permission?: RunnerPermission | undefined }): void {
    this.#events.emit(eventName.studioMessage, { level: 'warn', message, permission })
  }

  // Studio shows the thrown message, and the host logs the same text.
  async #refuse({
    message,
    permission,
    code = Diagnostics.code.studioCommandRefused,
  }: {
    message: string
    permission?: RunnerPermission | undefined
    code?: ProblemCode
  }): Promise<never> {
    this.#warn({ message, permission })
    throw new Diagnostics.Error({ code, severity: 'error', message })
  }

  #assertConnected(): void {
    if (!this.#session.info) {
      throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Studio must call connect() before any other command' })
    }
  }

  async #endRequest({ requestedBy, ...end }: StudioEventPayloads['studio:request:done']): Promise<void> {
    // Another member's display name is printed in this terminal, so it must not carry escape sequences.
    const name =
      typeof requestedBy === 'string'
        ? stripVTControlCharacters(requestedBy)
            .replace(/\p{Cc}/gu, '')
            .slice(0, MAX_REQUESTED_BY_LENGTH)
        : undefined
    // The events of a run are relayed after they are sent, and the end of its request comes last.
    await nextTurn()
    this.#events.emit(eventName.studioRequestDone, { ...end, requestedBy: name })
  }

  connect(info: RunnerConnectInfo): Promise<ConnectMessagePayload> {
    return this.#connect(info).catch((error: unknown) => {
      this.#session.info = undefined
      this.#session.closeIfFailed?.()
      throw error
    })
  }

  async #connect(sent: RunnerConnectInfo): Promise<ConnectMessagePayload> {
    const info = connectInfoOf(sent)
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
      const disk = await this.#readDiskOutput(config).catch((error: unknown) => {
        this.#warn({ message: `Could not read the output directory: ${getErrorMessage(error)}` })
        return undefined
      })
      entries.push({ ...toEntryView(config, extensions), ...(disk && { disk }) })
    }
    this.#session.connected.resolve(info)
    const signature = signChallenge({ privateKey: this.#options.privateKey, challenge: info.challenge })

    return {
      versions: { kubb: kubbVersion, runner: version },
      root,
      config: { path: configPath, ...(file && { file }), extensions: [...extensions.values()], configs: entries },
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

  startGeneration(sent: GenerateInput): GenerationRun {
    const input = withoutAbsentFields(sent)
    return this.#track({ input, canceled: 'Generation canceled', work: (run) => this.#runGeneration({ ...input, run: { id: run.id } }, run) })
  }

  /** Streams the events of one run while `work` fills it, and closes the run when that settles. */
  #track<TResult>({
    input,
    canceled,
    work,
  }: {
    input: { run?: { id?: unknown } | null } | null | undefined
    canceled: string
    work: (run: Run) => Promise<TResult>
  }): GenerationRunTarget<TResult> {
    // A request that names no run gets an empty id, which the run refuses.
    const run = createRun({ id: runIdOf(input) ?? '' })
    this.#options.onRun?.(run)
    const track = async () => {
      try {
        return await work(run)
      } finally {
        run.close()
      }
    }
    const result = track()
    // A disconnect can reject this after the remote caller disappeared.
    void settled(result)

    return new GenerationRunTarget({ stream: this.#events.relay({ run, result }), result, stop: () => run.cancel(new Error(canceled)) })
  }

  async #runGeneration(input: GenerateInput, run: Run): Promise<GenerateResult> {
    this.#assertConnected()
    // Checked before the first `await`, so two calls in the same tick can't both pass.
    if (this.#session.closed) throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Connection is closed' })
    // The run id becomes a key for the kept output, so a malformed one is refused before any work.
    if (!input.run.id) return this.#refuse({ message: RunnerMessage.RUN_REQUIRED })
    const config = withoutAbsentConfigFields(input.config)
    if (config !== undefined && !isStudioConfigPatch(config)) return this.#refuse({ message: RunnerMessage.CONFIG_PATCH_INVALID })
    if (this.#session.active) return this.#refuse({ message: RunnerMessage.GENERATION_IN_PROGRESS })
    if (this.#session.install) return this.#refuse({ message: RunnerMessage.INSTALL_IN_PROGRESS })
    if (this.#session.saving) return this.#refuse({ message: RunnerMessage.SAVE_IN_PROGRESS })
    // Read once, so a `connect()` during the run cannot change its mode.
    const mode: GenerationMode = {
      managed: this.#managed,
      permissions: this.#permissions,
      generations: this.#generations,
    }
    const { config: _sent, ...request } = input
    return runGeneration({
      input: { ...request, ...(config && { config }) },
      mode,
      run,
      context: {
        options: this.#options,
        session: this.#session,
        maxSetMb: this.#limits.maxMb,
        refuse: (refusal) => this.#refuse(refusal),
        warn: (warning) => this.#warn(warning),
        endRequest: (end) => this.#endRequest(end),
      },
    })
  }

  build(sent: BuildInput): BuildRun {
    const input = withoutAbsentFields(sent)
    return this.#track({ input, canceled: 'Build canceled', work: (run) => this.#runBuild({ ...input, run: { id: run.id } }, run) })
  }

  async #runBuild(input: BuildInput, run: Run): Promise<BuildResult> {
    this.#assertConnected()
    if (this.#session.closed) throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Connection is closed' })
    return runBuild({
      input,
      run,
      context: {
        options: this.#options,
        session: this.#session,
        managed: this.#managed,
        permissions: this.#permissions,
        refuse: (refusal) => this.#refuse(refusal),
        endRequest: (end) => this.#endRequest(end),
      },
    })
  }

  async saveConfig(sent: SaveConfigInput): Promise<SaveResult> {
    const input = withoutAbsentFields(sent)
    this.#assertConnected()
    const { root, configFile, configPath } = this.#options
    return saveConfig({
      input,
      context: {
        root,
        configFile,
        configPath,
        session: this.#session,
        permissions: () => this.#permissions,
        managed: () => this.#managed,
        busy: () => this.#busy(),
        warn: (warning) => this.#warn(warning),
        fail: (error) => this.#events.emit(eventName.studioMessage, { level: 'error', message: getErrorMessage(error) }),
        endRequest: (end) => this.#endRequest(end),
      },
    })
  }

  async installExtension(input: InstallExtensionInput): Promise<InstallExtensionResult> {
    this.#assertConnected()
    return installExtension(withoutAbsentFields(input), this.#extensionContext())
  }

  async updateExtensions(input: UpdateExtensionsInput): Promise<UpdateExtensionsResult> {
    this.#assertConnected()
    return updateExtensions(withoutAbsentFields(input), this.#extensionContext())
  }

  async removeExtension(input: RemoveExtensionInput): Promise<RemoveExtensionResult> {
    this.#assertConnected()
    return removeExtension(withoutAbsentFields(input), this.#extensionContext())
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
      endRequest: (end) => this.#endRequest(end),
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
    const finished = Promise.withResolvers<void>()
    this.#session.install = { abort: () => controller.abort(), settled: finished.promise }
    try {
      return await runTool({ label: `kubb ${args[0]}`, command: process.execPath, args: [bin, ...args], cwd: this.#options.root, signal: controller.signal })
    } finally {
      this.#session.install = undefined
      finished.resolve()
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
    await this.#endRequest({ request: 'readInput', message: 'read the API input', status: 'success' })

    return { input: kept }
  }

  /** Returns the document a kept run generated from, such as the bundled OpenAPI document. Refused without `allowReadInput`. */
  async readDocument(input: ReadDocumentInput): Promise<ReadDocumentResult> {
    const { runId, generation } = await this.#keptRun(input)
    if ((generation.documentBytes ?? 0) > MAX_DOCUMENT_BYTES) return this.#refuse({ message: RunnerMessage.DOCUMENT_TOO_LARGE })
    const kept = generation.documentBytes ? await this.#generations.readDocument(runId) : undefined
    if (!kept) return this.#refuse({ message: RunnerMessage.NO_DOCUMENT })
    await this.#endRequest({ request: 'readDocument', message: 'read the API document', status: 'success' })

    return { document: kept }
  }

  /**
   * Returns the requested files of a kept run, one page of lines at a time. Refused without `allowRead`.
   */
  async readFiles(sent: ReadFilesInput): Promise<ReadFilesResult> {
    const input = withoutAbsentFields(sent)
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
    const message = `read ${Object.keys(result.files).length}/${paths.length} requested file${paths.length === 1 ? '' : 's'}`
    await this.#endRequest({ request: 'readFiles', message, status: 'success' })

    return result
  }
}

async function runSession({
  options,
  events,
  openRpc,
  url,
  instanceId,
}: {
  options: ResolvedConnectRunnerOptions
  events: RunnerEvents
  openRpc: OpenRpc
  url: URL
  instanceId: string
}) {
  const { signal, heartbeatInterval, studioUrl, version } = options
  const token = typeof options.token === 'function' ? await options.token() : options.token
  if (signal?.aborted) return { code: 1000, reason: '', connected: false }
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  const runner = new Runner({ options, session, events })
  const rpc = openRpc({ url, token, instanceId, runner })
  signal?.addEventListener('abort', rpc.close, { once: true })
  // Cleared by the heartbeat once Studio calls connect(), which can take a while to load the config.
  let timer: ReturnType<typeof setTimeout> | undefined
  const startDeadline = async (): Promise<void> => {
    await rpc.opened
    if (session.closed || session.info) return
    timer = setTimeout(() => {
      if (session.info) session.closeIfFailed = rpc.close
      else rpc.close()
    }, CONNECT_TIMEOUT_MS)
  }
  void startDeadline()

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
    if (failed) {
      rpc.close()
      return
    }
    if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
  }

  const onConnected = ({ runner: identity, studioVersion }: RunnerConnectInfo): void => {
    clearTimeout(timer)
    // Connected, so a later failed connect() is Studio's retry, not a missed deadline.
    session.closeIfFailed = undefined
    events.emit(eventName.studioConnected, { url: studioUrl, runner: identity, versions: { studio: studioVersion, kubb: kubbVersion, runner: version } })
    if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
  }
  const whenConnected = async (): Promise<void> => {
    let info: RunnerConnectInfo
    try {
      info = await session.connected.promise
    } catch {
      // The peer left before the handshake.
      return
    }
    onConnected(info)
  }
  void whenConnected()

  const close = await rpc.closed
  clearTimeout(timer)
  signal?.removeEventListener('abort', rpc.close)
  await endSession({ session, events })

  return { ...close, connected: session.info !== undefined }
}

async function endSession({ session, events }: { session: Session; events: RunnerEvents }): Promise<void> {
  session.closed = true
  session.connected.reject(new Error('The socket closed before Studio called connect()'))
  if (session.active) {
    session.active.abort()
    events.emit(eventName.studioMessage, { level: 'warn', message: 'Canceled the running generation: the connection to Kubb Studio closed' })
  }
  await session.active?.settled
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
    maxRetryDelay: options.maxRetryDelay ?? MAX_RETRY_DELAY_MS,
    heartbeatInterval: Math.min(Math.max(options.heartbeatInterval ?? HEARTBEAT_INTERVAL_MS, MIN_HEARTBEAT_INTERVAL_MS), MAX_HEARTBEAT_INTERVAL_MS),
  }
}

export type ConnectionOptions = { options: ConnectRunnerOptions; events: RunnerEvents; openRpc: OpenRpc }

// Throws when Studio closed the socket because it refuses this runner, which no reconnect fixes.
function assertAccepted({ code, reason, studioUrl }: { code: number; reason: string; studioUrl: string }): void {
  if (code === RunnerCloseCode.UNAUTHORIZED) throw new InvalidRunnerTokenError(studioUrl)
  if (code === RunnerCloseCode.INCOMPATIBLE) throw new IncompatibleRunnerError({ studioUrl, detail: reason })
}

async function keepConnected({ options, events, openRpc }: ConnectionOptions): Promise<void> {
  const resolved = resolveConnectOptions(options)
  const { studioUrl, signal, maxRetryDelay } = resolved
  const url = secureUrl({ studioUrl, path: SOCKET_PATH, socket: true })
  // One per call, so a reconnect is the same process to Studio and a restart is a new one.
  const instanceId = randomUUID()
  let attempt = 0

  for (;;) {
    if (signal?.aborted) return
    const { code, reason, connected } = await runSession({ options: resolved, events, openRpc, url, instanceId })
    if (signal?.aborted) return

    // Each of Studio's own close codes is final: it refused this runner, another process took over, or someone stopped it.
    const final = Object.values<number>(RunnerCloseCode).includes(code)
    // Reset only once Studio called connect(), so a socket that opens and closes again backs off.
    if (connected) attempt = 0
    const retryDelayMs = final ? undefined : Math.round(Math.random() * Math.min(1_000 * 2 ** Math.min(attempt++, 16), maxRetryDelay))
    events.emit(eventName.studioDisconnected, { code, reason, retryDelayMs })
    assertAccepted({ code, reason, studioUrl })
    if (retryDelayMs === undefined) return

    await delay(retryDelayMs, undefined, { signal }).catch(() => {})
  }
}

// Starts `serve` and hands its events to the host, which end when it does.
function openConnection(serve: (events: RunnerEvents) => Promise<void>): RunnerConnection {
  const events = new RunnerEvents()
  const serveUntilClosed = async () => {
    try {
      await serve(events)
    } finally {
      events.close()
    }
  }
  const closed = serveUntilClosed()
  // A host can read `events` to the end before it awaits `closed`.
  void settled(closed)

  return { events: events.stream, closed }
}

/**
 * The connection loop with a swappable transport. {@link connectRunner} passes a real WebSocket.
 */
export function runConnection({ options, openRpc }: Omit<ConnectionOptions, 'events'>): RunnerConnection {
  return openConnection((events) => keepConnected({ options, events, openRpc }))
}

/**
 * Connects this project to Kubb Studio and serves its commands until `signal` aborts. Reconnects
 * with jittered backoff. `closed` resolves when another process of the runner takes over or someone stops it from Studio,
 * and rejects with {@link InvalidRunnerTokenError} so the host can pair again, or {@link IncompatibleRunnerError}.
 *
 * @example
 * ```ts
 * const runner = connectRunner({ token, configPath: 'kubb.config.ts', loadConfigs, version: '1.0.0', signal })
 * for await (const event of runner.events) {
 *   if (event.type === eventName.studioConnected) console.log(`Connected as ${event.data.runner.slug}`)
 * }
 * await runner.closed
 * ```
 */
export function connectRunner(options: ConnectRunnerOptions): RunnerConnection {
  return runConnection({ options, openRpc: createWebSocketRpc })
}

/**
 * Serves this project's runner commands to one peer over `transport` until it closes or `signal` aborts, with no
 * pairing, token, heartbeat or reconnect. The peer calls `connect()` first, as Studio does.
 */
export function serveRunner(options: ServeRunnerOptions): RunnerConnection {
  return openConnection((events) => servePeer({ options, events }))
}

async function servePeer({ options: { transport, signal, ...options }, events }: { options: ServeRunnerOptions; events: RunnerEvents }): Promise<void> {
  if (signal?.aborted) return
  const root = options.root ?? process.cwd()
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  // Nothing here waits for the handshake, so its rejection when the peer leaves first is expected.
  void settled(session.connected.promise)
  const runner = new Runner({
    session,
    events,
    options: {
      ...options,
      root,
      runnerType: options.runnerType ?? 'user',
      configFile: path.resolve(root, options.configPath),
      permissions: { ...NO_PERMISSIONS, ...options.permissions },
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
  await endSession({ session, events })
}
