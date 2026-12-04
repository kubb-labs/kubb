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
import { signAgentPayload } from './agentKey.ts'
import { type ExtensionCommandContext, installExtension, readInstalledExtensions, removeExtension, updateExtensions } from './extensions.ts'
import { createGenerationStream } from './generationStream.ts'
import { type GenerationMode, GenerationRunTarget, runGeneration } from './generationRun.ts'
import { createGenerationStore, type GenerationStore, listDisk, resolveGenerationLimits } from './generations.ts'
import {
  AGENT_SOCKET_PATH,
  type AgentApi,
  AgentPermission,
  AgentCloseCode,
  AgentMessage,
  type AgentConnectInfo,
  type AgentPermissions,
  AgentSignatureContext,
  type AgentType,
  type ConfigEntryView,
  type ConnectMessagePayload,
  type DiskOutput,
  type GenerateInput,
  type GenerateResult,
  type GenerationRun,
  MAX_CONNECT_CHALLENGE_LENGTH,
  MAX_FILES_PER_REQUEST,
  MAX_PAGE_LINES,
  type ReadFilesInput,
  type ReadFilesResult,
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
import { defaultStudioUrl, secureUrl } from './url.ts'

const HEARTBEAT_INTERVAL_MS = 30_000
// Studio marks an agent offline after its liveness window, so a slower cadence would look dead.
const MAX_HEARTBEAT_INTERVAL_MS = 60_000
// A shorter cadence sends pings back to back, each racing its own timeout.
const MIN_HEARTBEAT_INTERVAL_MS = 1_000
const PING_TIMEOUT_MS = 10_000
// How long Studio has to call connect() once the socket is opened.
const CONNECT_TIMEOUT_MS = 30_000
const MAX_RETRY_DELAY_MS = 30_000
const DISK_SNAPSHOT_MAX_FILES = 10_000
const MAX_REQUESTED_BY_LENGTH = 64
const MANAGED_FLAG_IGNORED = 'Ignored the managed flag from Kubb Studio: this agent did not start as a managed agent'

/**
 * Studio closed with {@link AgentCloseCode.UNAUTHORIZED}. Hosts forget the token and pair again.
 */
export class InvalidAgentTokenError extends Diagnostics.Error {
  constructor(studioUrl: string) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: `Kubb Studio rejected this agent's token. It expired or was revoked, or the agent was deleted in ${studioUrl}.`,
      help: 'Pair again with `kubb studio login`.',
    })
    this.name = 'InvalidAgentTokenError'
  }
}

/**
 * Studio closed with {@link AgentCloseCode.INCOMPATIBLE}. Only an upgrade helps.
 */
export class IncompatibleAgentError extends Diagnostics.Error {
  constructor({ studioUrl, detail }: { studioUrl: string; detail?: string }) {
    super({
      code: Diagnostics.code.studioIncompatible,
      severity: 'error',
      message: `Kubb Studio at ${studioUrl} requires a newer agent${detail ? `: ${detail}` : ''}.`,
      help: 'Upgrade kubb or the Kubb agent image.',
    })
    this.name = 'IncompatibleAgentError'
  }
}

export type StudioConnectedContext = AgentConnectInfo & {
  url: string
  /**
   * The Studio, runtime, and host versions, so a host can show a mismatch.
   */
  versions: { studio: string; kubb: string; agent: string }
}

declare global {
  namespace Kubb {
    interface KubbHooksRegistry {
      /**
       * Fired after each handshake, including reconnects.
       */
      'studio:connected': [ctx: StudioConnectedContext]
      'studio:disconnected': [ctx: { code: number; reason: string }]
      'studio:reconnecting': [ctx: { delayMs: number }]
      /**
       * A finished command and what it did, such as `applied 2/3 edits to kubb.config.ts`.
       */
      'studio:command': [
        ctx: {
          command: 'generate' | 'saveConfig' | 'installExtension' | 'updateExtensions' | 'removeExtension' | 'readFiles' | 'readInput'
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
       */
      'studio:warn': [ctx: { message: string; permission?: AgentPermission }]
      'studio:error': [ctx: { error: Error }]
    }
  }
}

export type ConnectAgentOptions = {
  /**
   * The agent's bearer token, from {@link pairAgent}. A function is read before every socket opens.
   */
  token: string | (() => string | Promise<string>)
  /**
   * The agent key from `generateAgentKey`, which signs the connect challenge.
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
  permissions?: Partial<AgentPermissions>
  /**
   * The kind of agent the host runs. Only a `managed` agent lets Studio send the spec to generate from, as
   * content, a URL or a git file, which this agent then fetches or checks out. Studio's `managed` flag on any
   * other agent is ignored with a warning.
   * @default 'user'
   */
  agentType?: AgentType
  /** The CLI entry `installExtension` runs `kubb add` with. Found through the project's `kubb` or `@kubb/cli` dependency when omitted. */
  kubbBin?: string
  /**
   * Receives the `studio:*` hooks and the `kubb:*` hooks of every generation.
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
   */
  debug?: boolean
}

type ResolvedConnectAgentOptions = Required<Omit<ConnectAgentOptions, 'signal' | 'kubbBin' | 'privateKey'>> & {
  signal?: AbortSignal
  kubbBin?: string
  privateKey?: string
  permissions: AgentPermissions
  configFile: string
  /**
   * The URL and git inputs this process saved into the config for Studio. Kept across reconnects.
   */
  savedInputs: Set<string>
}

type HostOptions = Omit<ResolvedConnectAgentOptions, 'token' | 'studioUrl' | 'maxRetryDelay' | 'heartbeatInterval' | 'signal'>

export type ServeAgentOptions = Pick<
  ConnectAgentOptions,
  'configPath' | 'loadConfigs' | 'version' | 'root' | 'permissions' | 'agentType' | 'kubbBin' | 'hooks' | 'signal' | 'debug'
> & {
  /** Carries the commands of the one peer this agent serves, such as {@link lineTransport} over a pipe. */
  transport: RpcTransport
}

/** The id of the run a request names, or `undefined` when it names none. */
function runIdOf(input: { run?: { id?: unknown } | null } | null | undefined): string | undefined {
  const id = input?.run?.id
  return typeof id === 'string' && id ? id : undefined
}

function fileRequestProblem(input: ReadFilesInput | null | undefined): AgentMessage | undefined {
  if (!Array.isArray(input?.paths)) return AgentMessage.FILE_REQUEST_INVALID
  if (input.paths.length > MAX_FILES_PER_REQUEST) return AgentMessage.TOO_MANY_FILES
  return isValidPage(input) ? undefined : AgentMessage.INVALID_PAGE
}

function isValidPage({ cursor, limit }: Pick<ReadFilesInput, 'cursor' | 'limit'>): boolean {
  if (limit === undefined) return cursor === undefined
  if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) return false
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_PAGE_LINES
}

type AgentOptions = { options: HostOptions; session: Session }

// Cap'n Web exposes only prototype methods, so the public methods are exactly `AgentApi`.
class Agent extends RpcTarget implements AgentApi {
  readonly #options: HostOptions
  readonly #session: Session
  readonly #limits = resolveGenerationLimits()
  #store: GenerationStore | undefined

  constructor({ options, session }: AgentOptions) {
    super()
    this.#options = options
    this.#session = session
  }

  // Only the host decides, so a Studio that sends `managed: true` cannot unlock specs it sends on a project agent.
  get #managed(): boolean {
    return this.#options.agentType === 'managed'
  }

  get #permissions(): AgentPermissions {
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

  #warn({ message, permission }: { message: string; permission?: AgentPermission }): Promise<void> {
    return emit(this.#options.hooks, 'studio:warn', { message, permission })
  }

  // Studio shows the thrown message, and the host logs the same text.
  async #refuse({
    message,
    permission,
    code = Diagnostics.code.studioCommandRefused,
  }: {
    message: string
    permission?: AgentPermission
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

  connect(info: AgentConnectInfo): Promise<ConnectMessagePayload> {
    return this.#connect(info).catch((error: unknown) => {
      this.#session.info = undefined
      this.#session.closeIfFailed?.()
      throw error
    })
  }

  async #warnIgnoredManagedFlag(info: AgentConnectInfo): Promise<void> {
    if (info?.managed === true && !this.#managed) await this.#warn({ message: MANAGED_FLAG_IGNORED })
  }

  async #connect(info: AgentConnectInfo): Promise<ConnectMessagePayload> {
    this.#session.info = info
    await this.#warnIgnoredManagedFlag(info)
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
        ? signAgentPayload({ privateKey, context: AgentSignatureContext.CONNECT, payload: challenge })
        : undefined

    return {
      versions: { kubb: kubbVersion, agent: version },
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
    // A request that names no run gets an empty id, which `#runGeneration` refuses.
    const runId = runIdOf(input) ?? ''
    const stream = createGenerationStream({ hooks: this.#options.hooks, runId, debug: this.#options.debug })
    const controller = new AbortController()
    const result = this.#runGeneration({ ...input, run: { id: runId } }, controller).then(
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
        controller.abort(new Error('Generation canceled'))
        stream.fail()
      },
    })
  }

  async #runGeneration(input: GenerateInput, controller: AbortController): Promise<GenerateResult> {
    this.#assertConnected()
    // Checked before the first `await`, so two calls in the same tick can't both pass.
    if (this.#session.closed) throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Connection is closed' })
    // The run id becomes a key for the kept output, so a malformed one is refused before any work.
    if (!input.run.id) return this.#refuse({ message: AgentMessage.RUN_REQUIRED })
    if (input.config !== undefined && !isStudioConfigPatch(input.config)) return this.#refuse({ message: AgentMessage.CONFIG_PATCH_INVALID })
    if (this.#session.active) return this.#refuse({ message: AgentMessage.GENERATION_IN_PROGRESS })
    if (this.#session.install) return this.#refuse({ message: AgentMessage.INSTALL_IN_PROGRESS })
    if (this.#session.saving) return this.#refuse({ message: AgentMessage.SAVE_IN_PROGRESS })
    // Read once, so a `connect()` during the run cannot change its mode.
    const mode: GenerationMode = {
      managed: this.#managed,
      agentType: this.#options.agentType,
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
        savedInputs: this.#options.savedInputs,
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
  #busy(): AgentMessage | undefined {
    if (this.#session.active) return AgentMessage.GENERATION_IN_PROGRESS
    if (this.#session.install) return AgentMessage.INSTALL_IN_PROGRESS
    if (this.#session.saving) return AgentMessage.SAVE_IN_PROGRESS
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

  /**
   * Returns the Kubb AST a kept run parsed its spec into. Refused without `allowReadAst`.
   */
  async readInput(input: ReadInputInput): Promise<ReadInputResult> {
    this.#assertConnected()
    if (!this.#permissions.allowReadAst) return this.#refuse({ message: AgentMessage.READ_AST_NOT_ALLOWED, permission: AgentPermission.READ_AST })
    const runId = runIdOf(input)
    if (!runId) return this.#refuse({ message: AgentMessage.RUN_REQUIRED })

    const generation = await this.#generations.get(runId)
    if (!generation) return this.#refuse({ message: AgentMessage.GENERATION_GONE })
    // A rerun can leave an earlier run's input on disk, so trust only what this run kept.
    const kept = generation.inputBytes ? await this.#generations.readInput(runId) : undefined
    if (!kept) return this.#refuse({ message: AgentMessage.NO_INPUT })
    await this.#logCommand('readInput', 'read the API input')

    return { input: kept }
  }

  /**
   * Returns the requested files of a kept run, one page of lines at a time. Refused without `allowRead`.
   */
  async readFiles(input: ReadFilesInput): Promise<ReadFilesResult> {
    this.#assertConnected()
    if (!this.#permissions.allowRead) return this.#refuse({ message: AgentMessage.READ_NOT_ALLOWED, permission: AgentPermission.READ })
    const runId = runIdOf(input)
    if (!runId) return this.#refuse({ message: AgentMessage.FILE_REQUEST_INVALID })
    const problem = fileRequestProblem(input)
    if (problem) return this.#refuse({ message: problem })
    const { paths } = input

    const generation = await this.#generations.get(runId)
    if (!generation) return this.#refuse({ message: AgentMessage.GENERATION_GONE })

    // Only paths the set holds are read, never an arbitrary path.
    const result = await this.#generations.read({ generation, paths, cursor: input.cursor, limit: input.limit })
    await this.#logCommand('readFiles', `read ${Object.keys(result.files).length}/${paths.length} requested file${paths.length === 1 ? '' : 's'}`)

    return result
  }
}

async function runSession({ options, openRpc, url, instanceId }: { options: ResolvedConnectAgentOptions; openRpc: OpenRpc; url: URL; instanceId: string }) {
  const { hooks, signal, heartbeatInterval, studioUrl, version } = options
  const token = typeof options.token === 'function' ? await options.token() : options.token
  if (signal?.aborted) return { code: 1000, reason: '', connected: false }
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  const agent = new Agent({ options, session })
  const rpc = openRpc({ url, token, instanceId, agent })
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
      await emit(hooks, 'studio:connected', { ...info, url: studioUrl, versions: { studio: info.studioVersion, kubb: kubbVersion, agent: version } })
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

const NO_PERMISSIONS: AgentPermissions = {
  allowWrite: false,
  allowConfigEdit: false,
  allowInstall: false,
  allowUpdate: false,
  allowRemove: false,
  allowSaveInput: false,
  allowExec: false,
  allowRead: false,
  allowReadAst: false,
}

/**
 * The connection loop with a swappable transport. {@link connectAgent} passes a real WebSocket.
 */
export async function runAgent({ options, openRpc }: { options: ConnectAgentOptions; openRpc: OpenRpc }): Promise<void> {
  const root = options.root ?? process.cwd()
  const resolved: ResolvedConnectAgentOptions = {
    ...options,
    studioUrl: options.studioUrl ?? defaultStudioUrl,
    root,
    agentType: options.agentType ?? 'user',
    configFile: path.resolve(root, options.configPath),
    permissions: { ...NO_PERMISSIONS, ...options.permissions },
    savedInputs: new Set(),
    hooks: options.hooks ?? new Hookable<KubbHooks>(),
    maxRetryDelay: options.maxRetryDelay ?? MAX_RETRY_DELAY_MS,
    heartbeatInterval: Math.min(Math.max(options.heartbeatInterval ?? HEARTBEAT_INTERVAL_MS, MIN_HEARTBEAT_INTERVAL_MS), MAX_HEARTBEAT_INTERVAL_MS),
    debug: options.debug ?? false,
  }
  const { studioUrl, hooks, signal, maxRetryDelay } = resolved
  const url = secureUrl({ studioUrl, path: AGENT_SOCKET_PATH, socket: true })
  // One per call, so a reconnect is the same process to Studio and a restart is a new one.
  const instanceId = randomUUID()
  let attempt = 0

  while (!signal?.aborted) {
    const { code, reason, connected } = await runSession({ options: resolved, openRpc, url, instanceId })
    if (signal?.aborted) return
    await emit(hooks, 'studio:disconnected', { code, reason })

    if (code === AgentCloseCode.UNAUTHORIZED) throw new InvalidAgentTokenError(studioUrl)
    if (code === AgentCloseCode.INCOMPATIBLE) throw new IncompatibleAgentError({ studioUrl, detail: reason })
    if (code === AgentCloseCode.SUPERSEDED) return

    // Reset only once Studio called connect(), so a socket that opens and closes again backs off.
    if (connected) attempt = 0
    const delayMs = Math.random() * Math.min(1_000 * 2 ** Math.min(attempt++, 16), maxRetryDelay)
    await emit(hooks, 'studio:reconnecting', { delayMs })
    await delay(delayMs, undefined, { signal }).catch(() => {})
  }
}

/**
 * Connects this project to Kubb Studio and serves its commands until `signal` aborts. Reconnects
 * with jittered backoff, and resolves when another process of the agent takes over. Rejects with
 * {@link InvalidAgentTokenError} so the host can pair again, or {@link IncompatibleAgentError}.
 *
 * @example
 * ```ts
 * const hooks = new Hookable<KubbHooks>()
 * hooks.hook('studio:connected', ({ agent }) => console.log(`Connected as ${agent.slug}`))
 *
 * await connectAgent({ token, configPath: 'kubb.config.ts', loadConfigs, version: '1.0.0', hooks, signal })
 * ```
 */
export function connectAgent(options: ConnectAgentOptions): Promise<void> {
  return runAgent({ options, openRpc: createWebSocketRpc })
}

/**
 * Serves this project's agent commands to one peer over `transport` until it closes or `signal` aborts, with no
 * pairing, token, heartbeat or reconnect. The peer calls `connect()` first, as Studio does.
 */
export async function serveAgent({ transport, signal, ...options }: ServeAgentOptions): Promise<void> {
  if (signal?.aborted) return
  const root = options.root ?? process.cwd()
  const hooks = options.hooks ?? new Hookable<KubbHooks>()
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  // Nothing here waits for the handshake, so its rejection when the peer leaves first is expected.
  session.connected.promise.catch(() => {})
  const agent = new Agent({
    session,
    options: {
      ...options,
      root,
      hooks,
      agentType: options.agentType ?? 'user',
      configFile: path.resolve(root, options.configPath),
      permissions: { ...NO_PERMISSIONS, ...options.permissions },
      savedInputs: new Set(),
      debug: options.debug ?? false,
    },
  })
  const peer = new RpcSession(transport, agent).getRemoteMain()
  const closed = Promise.withResolvers<void>()
  // Disposing the main stub shuts the session down, which aborts the transport.
  const stop = () => peer[Symbol.dispose]()
  peer.onRpcBroken(() => closed.resolve())
  signal?.addEventListener('abort', stop, { once: true })

  await closed.promise
  signal?.removeEventListener('abort', stop)
  await endSession({ session, hooks })
}
