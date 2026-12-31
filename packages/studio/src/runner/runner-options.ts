import type { Config, Run } from '@kubb/core'
import type { RpcTransport } from 'capnweb'
import type { BuildModule } from '../generation/run-build.ts'
import type { RunnerPermissions, RunnerType } from '../protocol.ts'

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

export type ResolvedConnectRunnerOptions = ConnectRunnerOptions & {
  studioUrl: string
  root: string
  runnerType: RunnerType
  permissions: RunnerPermissions
  maxRetryDelay: number
  heartbeatInterval: number
  configFile: string
}

export type HostOptions = Omit<ResolvedConnectRunnerOptions, 'token' | 'studioUrl' | 'maxRetryDelay' | 'heartbeatInterval' | 'signal'> & {
  studioUrl?: string | undefined
}

export type ServeRunnerOptions = Pick<
  ConnectRunnerOptions,
  'configPath' | 'loadConfigs' | 'version' | 'root' | 'permissions' | 'runnerType' | 'kubbBin' | 'onRun' | 'signal'
> & {
  /** Carries the commands of the one peer this runner serves, such as {@link lineTransport} over a pipe. */
  transport: RpcTransport
}

export const NO_PERMISSIONS: RunnerPermissions = {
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
