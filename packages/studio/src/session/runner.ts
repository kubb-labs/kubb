import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { getErrorMessage, nextTurn, read, settled } from '@internals/utils'
import { type Config, createRun, Diagnostics, eventName, type ProblemCode, type Run } from '@kubb/core'
import { RpcTarget } from 'capnweb'
import { version as kubbVersion } from '../../package.json'
import { cacheStorage } from '../generation/cache-storage.ts'
import { readConfigFileView, toEntryView } from '../config/config-view.ts'
import { saveConfig } from '../config/config-save.ts'
import { signRunnerPayload } from '../runner/runner-key.ts'
import '../runner/studio-diagnostics.ts'
import { type ExtensionCommandContext, installExtension, readInstalledExtensions, removeExtension, updateExtensions } from '../config/installed-extensions.ts'
import { runBuild } from '../generation/run-build.ts'
import { type GenerationMode, GenerationRunTarget, runGeneration } from '../generation/run-generation.ts'
import { GenerationStore, listDisk, resolveGenerationLimits } from '../generation/kept-generations.ts'
import {
  type RunnerApi,
  RunnerPermission,
  RunnerMessage,
  type RunnerConnectInfo,
  type RunnerPermissions,
  RunnerSignatureContext,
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
import type { RunnerEvents, StudioEventPayloads } from '../runner/runner-events.ts'
import { runTool } from '../runner/run-tool.ts'
import { isStudioConfigPatch, withoutAbsentConfigFields } from '../config/resolve-config.ts'
import { withoutAbsentFields } from '../runner/absent-fields.ts'
import type { Session } from '../runner/rpc.ts'
import type { HostOptions } from './runner-options.ts'

const DISK_SNAPSHOT_MAX_FILES = 10_000
const MAX_REQUESTED_BY_LENGTH = 64

/** The id of the run a request names, or `undefined` when it names none. */
function runIdOf(input: { run?: { id?: unknown } | null } | null | undefined): string | undefined {
  const id = input?.run?.id
  return typeof id === 'string' && id ? id : undefined
}

/** What the peer said about itself, without the optional fields it left empty. Throws when it names no runner or Studio version. */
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

export type RunnerOptions = { options: HostOptions; session: Session; events: RunnerEvents }

// Cap'n Web exposes only prototype methods, so the public methods are exactly `RunnerApi`.
export class Runner extends RpcTarget implements RunnerApi {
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
