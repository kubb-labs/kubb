import type { ValueOf } from '@internals/utils'
import type { InputNode } from '@kubb/ast'
import type { KubbHooks } from '@kubb/core'
import type { ConfigEdit, ConfigEditOutcome, ConfigFileView, ConfigRef, ExtensionEntry } from '@internals/shared'

export {
  ConfigEditOperation,
  type ConfigEdit,
  type ConfigEditOutcome,
  type ConfigFileView,
  type ConfigRef,
  type ConfigView,
  type ExtensionEntry,
  type InstalledExtensions,
  type OptionsView,
  type OptionValue,
  type PluginView,
} from '@internals/shared'

/**
 * JSON-serializable Kubb config exchanged over RPC. A live `kubb/kit` config holds
 * functions and class instances that cannot survive JSON, so both sides pass this flattened shape
 * and rebuild the real config from it.
 */
export type JSONKubbConfig = {
  /**
   * Plugins with their serialized options. `name` is the package name (e.g. `@kubb/plugin-ts`)
   * and `options` is an opaque blob the runner forwards to the plugin factory, without unsafe keys
   * such as `__proto__`. An entry with `disabled: true` is dropped even when the disk config's
   * `plugins` array still lists it.
   */
  plugins?: Array<{
    name: string
    options?: object
    disabled?: boolean
  }>
  /**
   * The spec a 'managed' runner generates from: raw OpenAPI / Swagger content (YAML or JSON string), a URL, or a
   * `git+<repo>#<ref>:<path>` input, never a file path. Without one it falls back to its disk config.
   * Any other runner always reads its spec from disk, so this is ignored with a `kubb:warn`.
   */
  input?: string
  /**
   * Adapter option overrides sent from Studio UI. Merged into the disk config's adapter options
   * and re-applied through the same adapter factory, since an adapter instance's functions
   * (`parse`, `getImports`, ...) can't survive JSON serialization over the WebSocket.
   */
  adapter?: object
  /**
   * Parser option overrides from Studio, matched to the disk config's parsers by `name` and
   * re-applied through each parser's factory, the same way `adapter` is.
   */
  parsers?: Array<{
    name: string
    options?: object
  }>
  /** Root `output` overrides for `barrel`, `format`, `lint`, `clean`, and `defaultBanner`. Other members are ignored. */
  output?: object
  /**
   * Which `defineConfig(...)` entry to generate from. Omitted runs the first one.
   */
  config?: ConfigRef
}

/**
 * The public, JSON-safe subset of Kubb lifecycle hooks. The core registry remains extensible;
 * adding a core hook does not publish it to Studio until it is listed here and projected below.
 */
export const generationEventTypes = [
  'kubb:plugin:start',
  'kubb:plugin:end',
  'kubb:build:start',
  'kubb:build:end',
  'kubb:files:processing:start',
  'kubb:files:processing:update',
  'kubb:files:processing:end',
  'kubb:info',
  'kubb:success',
  'kubb:warn',
  'kubb:error',
  'kubb:diagnostic',
  'kubb:generation:start',
  'kubb:generation:end',
  'kubb:generation:summary',
  'kubb:lifecycle:start',
  'kubb:lifecycle:end',
  'kubb:format:start',
  'kubb:format:end',
  'kubb:lint:start',
  'kubb:lint:end',
  'kubb:hooks:start',
  'kubb:hooks:end',
  'kubb:hook:start',
  'kubb:hook:line',
  'kubb:hook:end',
] as const satisfies ReadonlyArray<keyof KubbHooks>

/**
 * One of the lifecycle hooks {@link generationEventTypes} publishes.
 */
export type GenerationEventType = (typeof generationEventTypes)[number]

/**
 * The JSON-safe payload each published event carries. These are flattened on purpose: a core hook
 * context holds live objects (a `Config`, a `Storage`) that cannot cross the wire.
 */
export type GenerationEventPayloads = {
  'kubb:plugin:start': [ctx: { plugin: { name: string } }]
  'kubb:plugin:end': [ctx: { plugin: { name: string }; duration: number; success: boolean }]
  'kubb:build:start': [ctx: { config: { name?: string }; adapter: { name: string } }]
  'kubb:build:end': [ctx: { files: Array<{ path: string; name: string }>; outputDir: string }]
  'kubb:files:processing:start': [ctx: { total: number }]
  'kubb:files:processing:update': [
    ctx: {
      files: Array<{
        file: string
        processed: number
        total: number
        percentage: number
      }>
    },
  ]
  'kubb:files:processing:end': [ctx: { total: number }]
  'kubb:info': [ctx: { message: string; info?: string }]
  'kubb:success': [ctx: { message: string; info?: string }]
  'kubb:warn': [ctx: { message: string; info?: string }]
  'kubb:error': [ctx: { message: string; stack?: string }]
  'kubb:diagnostic': [
    ctx: {
      code: string
      message: string
      severity: string
      location?: { kind: string; pointer?: string; ref?: string }
      help?: string
      plugin?: string
      stack?: string
      /**
       * Where the problem sits in the spec, with `file` relative to the project root. Left out for a URL, inline
       * data, or a file outside the root.
       */
      position?: { file: string; line: number; column: number }
    },
  ]
  'kubb:generation:start': [ctx: { name?: string; plugins: number }]
  /**
   * A run finished. See `kubb:build:end` for files, `kubb:generation:summary` for the count, and
   * `readFiles` for contents.
   */
  'kubb:generation:end': []
  'kubb:generation:summary': [ctx: { duration: number; fileCount: number; failedPlugins: number; status: 'success' | 'failed' }]
  'kubb:lifecycle:start': []
  'kubb:lifecycle:end': []
  'kubb:format:start': []
  'kubb:format:end': []
  'kubb:lint:start': []
  'kubb:lint:end': []
  'kubb:hooks:start': []
  'kubb:hooks:end': []
  'kubb:hook:start': [ctx: { id?: string; command: string; args?: Array<string> }]
  'kubb:hook:line': [ctx: { id: string; line: string }]
  'kubb:hook:end': [
    ctx: {
      id?: string
      command: string
      args?: Array<string>
      success: boolean
      error?: { message: string; stack?: string }
    },
  ]
}

/**
 * Versioned envelope around one lifecycle event. Cap'n Web streams preserve the order the runner
 * emitted them in, so the receiver replays a run by reading the stream straight through.
 */
export type GenerationEvent = {
  [Type in GenerationEventType]: { type: Type; data: GenerationEventPayloads[Type] }
}[GenerationEventType] & {
  version: 1
  run: { id: string }
  timestamp: number
}

/**
 * Asks the runner to run one generation. `run.id` tags every event the run emits so a caller
 * watching several runs can tell them apart. `requestedBy` names the Studio user in the runner's
 * command log.
 */
export type GenerateInput = {
  run: { id: string }
  config: JSONKubbConfig
  /**
   * Display name of the Studio user who asked for the run, shown in the runner's run log.
   */
  requestedBy?: string
  /**
   * A short-lived `Authorization` header value that a managed runner sends with the git fetch of a `git+` input, to its origin only.
   */
  gitAuth?: { authorization: string }
  /** Generates into memory and writes no generated file, even with `allowWrite`. Needs `allowRead`, since the result holds `changes`. A runner before 5.31.0 ignores it. */
  dryRun?: boolean
}

/** A file a dry run would change on disk, relative to the project root, with line counts as `kubb generate --dry-run` prints them. */
export type DryRunChange = {
  path: string
  status: 'added' | 'modified' | 'deleted'
  linesAdded: number
  linesRemoved: number
}

/**
 * What a finished run produced.
 */
export type GenerateResult = {
  status: 'success' | 'failed'
  /**
   * Paths of the generated files, relative to the output directory.
   */
  files: Array<string>
  fileCount: number
  /**
   * Content fingerprint per file in `files`, to tell changed files apart without reading them.
   */
  hashes: Record<string, string>
  /** Where each schema and operation of the input was generated. Sent only with `allowReadInput`. */
  codeIndex?: CodeIndex
  /** Sent only for a {@link GenerateInput.dryRun}: the files the run would add, modify or delete on disk. */
  changes?: Array<DryRunChange>
  /** The Kubb release of the runner, and the version of each installed Kubb extension, as in `config.extensions`. */
  versions?: { kubb: string; packages: Record<string, string> }
}

/**
 * A generated declaration and the input key (JSON pointer) it came from. `path` is relative to the project root, as in
 * `files`. `line` and `column` are 1-based (UTF-16), unset when the parser cannot place the name or a formatter, linter
 * or `output.postGenerate` ran.
 */
export type CodeDeclaration = { name: string; pointer: string; path: string; line?: number; column?: number }

/** An operation of the input. `tags` holds its OpenAPI tags, unset when it has none. */
export type InputOperation = { pointer: string; operationId?: string; method?: string; path?: string; tags?: Array<string> }

/**
 * Links the input to the generated code, without file contents. `refs` maps each operation pointer and each named
 * schema pointer to the schema pointers it references directly. Studio derives the kinds and the usage from it.
 * `inputPositions` places each pointer in a local spec file, unset otherwise.
 */
export type CodeIndex = {
  declarations: Array<CodeDeclaration>
  operations: Array<InputOperation>
  refs: Record<string, Array<string>>
  inputPositions?: InputPositions
}

/** 1-based positions of each pointer's key in the spec file at `path`. */
export type InputPositions = { path: string; positions: Record<string, { line: number; column: number }> }

/**
 * Asks the runner to apply a batch of edits to the config file on disk. `requestedBy` as for {@link GenerateInput}.
 */
export type SaveConfigInput = {
  edits: Array<ConfigEdit>
  /**
   * Display name of the Studio user who asked for the save, shown in the runner's run log.
   */
  requestedBy?: string
}

/**
 * Per-edit outcomes. `changed` is false when every edit was a no-op, so a caller can skip reloading.
 */
export type SaveResult = { outcomes: Array<ConfigEditOutcome>; changed: boolean }

/** Asks the runner to run `kubb add <id>`: `owner/slug`, or a bare `slug` for an official extension. `requestedBy` as for {@link GenerateInput}. */
export type InstallExtensionInput = { id: string; requestedBy?: string }

/**
 * `installed` is false when the runner refused or `kubb add` failed, with `reason` saying why. A refusal's
 * `reason` is a {@link RunnerMessage}, and `permission` names the permission that was missing. When only
 * the extension's runtime libraries failed to install, `installed` is true and `reason` holds the output
 * that names them.
 */
export type InstallExtensionResult = { installed: boolean; reason?: string; permission?: RunnerPermission }

/** Asks the runner to run `kubb update [ids] --yes`. Empty `ids` updates every installed extension the registry lists. */
export type UpdateExtensionsInput = { ids?: Array<string>; requestedBy?: string }

/**
 * `updated` is false when the runner refused or `kubb update` failed. It stays true when only the runtime libraries
 * failed to install, with the output as `reason`. `reason` and `permission` as for {@link InstallExtensionResult}.
 */
export type UpdateExtensionsResult = { updated: boolean; reason?: string; permission?: RunnerPermission }

/** Asks the runner to run `kubb remove <id> --yes`. `requestedBy` as for {@link GenerateInput}. */
export type RemoveExtensionInput = { id: string; requestedBy?: string }

/**
 * `removed` is false when the runner refused or `kubb remove` failed. `reason` and `permission` as for {@link InstallExtensionResult}.
 */
export type RemoveExtensionResult = { removed: boolean; reason?: string; permission?: RunnerPermission }

/**
 * Reads an immutable output set kept on disk, from a generation or the initial connection.
 */
export type ReadFilesInput = {
  run: { id: string }
  paths: Array<string>
  cursor?: number
  limit?: number
}

/**
 * Where a paged read stands for one file: the cursor of the next page, `null` after the last one.
 */
export type FilePage = { nextCursor: number | null; totalLines: number }

/**
 * What a file read returns. `pages` is set only for a paged read.
 */
export type ReadFilesResult = { files: Record<string, string>; pages?: Record<string, FilePage> }

/**
 * Asks for the Kubb AST one run parsed its spec into. A run the runner no longer keeps fails with {@link RunnerMessage.GENERATION_GONE}.
 */
export type ReadInputInput = { run: { id: string } }

/**
 * The run's `InputNode`, as JSON. A ref schema names its target, which `input.schemas` holds, without a copy.
 */
export type ReadInputResult = { input: InputNode }

/** Asks for the source document one run generated from. A run the runner no longer keeps fails with {@link RunnerMessage.GENERATION_GONE}. */
export type ReadDocumentInput = { run: { id: string } }

/**
 * The run's document as the adapter read it, as JSON: for `@kubb/adapter-oas` the bundled OpenAPI document, whatever
 * the input was (a file, a URL, a git file, or content Studio sent).
 */
export type ReadDocumentResult = { document: Record<string, unknown> }

/**
 * Why the runner refuses a request. Studio matches on these to answer with the right status.
 */
export const RunnerMessage = {
  GENERATION_IN_PROGRESS: 'A generation is already in progress, please wait for it to finish',
  INSTALL_IN_PROGRESS: 'An extension install or update is running, please wait for it to finish',
  SAVE_IN_PROGRESS: 'The config is being saved, please wait for it to finish',
  MANAGED_INPUT_KIND: 'A managed runner generates from the OpenAPI document content, a URL, or a git file that Studio sends, not from a file path',
  CONFIG_ENTRY_NOT_FOUND: 'The config file has no entry at that position or with that name',
  RUN_REQUIRED: 'The request must name a run',
  CONFIG_PATCH_INVALID: 'The config from Studio must be an object, with plugins and parsers as lists of named entries and the adapter as an object',
  FILE_REQUEST_INVALID: 'The request must name an output set and carry paths',
  TOO_MANY_FILES: 'Too many paths were requested at once',
  INVALID_PAGE: 'The requested file page is invalid',
  /**
   * A read for a run whose files the runner no longer keeps.
   */
  GENERATION_GONE: 'The files of this generation are no longer kept on the runner, run the generation again',
  READ_NOT_ALLOWED: 'The runner was not granted permission to read generated files',
  /**
   * Reading the parsed spec is its own permission.
   */
  READ_INPUT_NOT_ALLOWED: 'The runner was not granted permission to read the parsed spec',
  NO_INPUT: 'This run kept no API input',
  NO_DOCUMENT: 'This run kept no API document',
  DOCUMENT_TOO_LARGE: 'The API document is too large to send',
  /**
   * A config edit other than `set-input` without `allowConfigEdit`. The result names {@link RunnerPermission.CONFIG_EDIT}.
   */
  CONFIG_EDIT_NOT_ALLOWED: 'The runner was not granted permission to edit kubb.config.ts',
  INPUT_EDIT_NOT_ALLOWED: 'The runner was not granted permission to save the input',
  INPUT_OUTSIDE_PROJECT: 'The input is a file outside the project',
  INPUT_PRIVATE_HOST: 'The input is a URL on a host that is not public',
  ADD_NOT_ALLOWED: 'The runner was not granted permission to add extensions',
  UPDATE_NOT_ALLOWED: 'The runner was not granted permission to update extensions',
  REMOVE_NOT_ALLOWED: 'The runner was not granted permission to remove extensions',
  REGISTRY_ID_INVALID: 'The request must carry a valid registry id',
  KUBB_NOT_INSTALLED: 'Kubb is not installed in the project',
} as const
export type RunnerMessage = ValueOf<typeof RunnerMessage>

/**
 * A generation in flight. Cap'n Web keeps the three calls pointed at the same run, so a caller can
 * read `events()` while `result()` is still pending and `cancel()` stops it early.
 */
export type GenerationRun = {
  events: () => Promise<ReadableStream<GenerationEvent>>
  result: () => Promise<GenerateResult>
  cancel: () => Promise<void>
}

/**
 * Every kind of runner Studio knows. A host passes its own kind to `connectRunner`.
 */
export type RunnerType = 'user' | 'local' | 'ci' | 'managed'

/**
 * What Studio knows about the runner on the other end of a socket. Studio passes it with every
 * {@link RunnerApi.connect} call. Its `managed` flag lets Studio send the spec, as content, a URL or a git file,
 * which the runner fetches or checks out. The host decides the rest.
 */
export type RunnerConnectInfo = {
  /**
   * A `managed` runner Studio hosts for the organization. It has no project spec on disk, so it
   * may generate from a spec Studio sends: the content, a URL, or a git file.
   */
  managed?: boolean
  runner: { slug: string }
  /** The organization that owns the runner. Absent when Studio sends none. */
  organization?: { slug: string }
  studioVersion: string
  /**
   * A challenge that a runner with a key signs in {@link ConnectMessagePayload.signature}.
   */
  challenge?: string
}

export const MAX_CONNECT_CHALLENGE_LENGTH = 1024

/**
 * What a signature is for. A signature made for one context never verifies for another.
 */
export const RunnerSignatureContext = {
  CONNECT: 'kubb-studio/runner-connect/v1',
  TOKEN_REFRESH: 'kubb-studio/runner-token-refresh/v1',
} as const
export type RunnerSignatureContext = ValueOf<typeof RunnerSignatureContext>

/**
 * The proof a runner with a key adds to a token refresh.
 */
export type TokenRefreshProof = {
  /**
   * When the proof was signed, in milliseconds since the Unix epoch.
   */
  signed_at: number
  signature: string
}

/**
 * Operations Studio invokes on a runner over its socket.
 */
export type RunnerApi = {
  /**
   * The first call on every socket, and again whenever Studio needs the current config.
   */
  connect: (info: RunnerConnectInfo) => Promise<ConnectMessagePayload>
  startGeneration: (input: GenerateInput) => GenerationRun
  saveConfig: (input: SaveConfigInput) => Promise<SaveResult>
  /** Refused without `allowAdd`. A runner from before `installExtension` rejects the call. */
  installExtension: (input: InstallExtensionInput) => Promise<InstallExtensionResult>
  /** Refused without `allowUpdate`. Installs packages only, so `kubb.config.ts` stays as it is. */
  updateExtensions: (input: UpdateExtensionsInput) => Promise<UpdateExtensionsResult>
  /** Refused without `allowRemove`. A runner from before `removeExtension` rejects the call. */
  removeExtension: (input: RemoveExtensionInput) => Promise<RemoveExtensionResult>
  readFiles: (input: ReadFilesInput) => Promise<ReadFilesResult>
  /**
   * Refused unless the runner was granted `allowRead`, like {@link RunnerApi.readFiles}.
   */
  readInput: (input: ReadInputInput) => Promise<ReadInputResult>
  /**
   * Refused unless the runner was granted `allowReadInput`, like {@link RunnerApi.readInput}. A runner from before
   * `readDocument` rejects the call.
   */
  readDocument: (input: ReadDocumentInput) => Promise<ReadDocumentResult>
}

/**
 * Operations a runner invokes on Studio over its socket.
 */
export type StudioApi = {
  /**
   * Keeps the connection alive. A ping that does not settle in time makes the runner reconnect.
   */
  ping: () => Promise<void>
}

/**
 * Close codes Studio sends when it ends a runner socket on purpose. `UNAUTHORIZED` means the token
 * was refused, so pair again. `SUPERSEDED`, `INCOMPATIBLE` and `STOPPED` mean stop. `STOPPED` is a person asking
 * Studio to stop the runner, and the pairing stays. Any other code, `1011` included, is an ordinary drop and the runner
 * reconnects.
 */
export const RunnerCloseCode = {
  UNAUTHORIZED: 4001,
  SUPERSEDED: 4002,
  INCOMPATIBLE: 4003,
  STOPPED: 4004,
} as const

/** Where a runner opens its WebSocket to Studio. */
export const SOCKET_PATH = '/api/me/socket'

/**
 * Optional header naming the process a socket belongs to, for runners that run several processes.
 */
export const RUNNER_INSTANCE_HEADER = 'x-kubb-instance-id'

/**
 * How many files a single `readFiles` request may ask for at once.
 */
export const MAX_FILES_PER_REQUEST = 50

/** Most lines one page may ask for. */
export const MAX_PAGE_LINES = 2000

export const MAX_SNAPSHOT_BYTES = 50 * 1024 * 1024

/** Largest document `readDocument` sends. Above it the reply would not fit in one message to Studio, which takes 32 MB. */
export const MAX_DOCUMENT_BYTES = 24 * 1024 * 1024

/**
 * Connection payload returned by {@link RunnerApi.connect}. Carries only what Studio renders, with
 * everything about the config under one key.
 */
export type ConnectMessagePayload = {
  /**
   * Always sent, so a mismatch is visible on both sides: Studio badges the connection with these
   * and the host prints them.
   */
  versions: {
    /**
     * The version of the `@kubb/studio` runtime the runner uses.
     */
    kubb: string
    /**
     * The version of the host itself (the Docker runner or the `kubb` CLI).
     */
    runner: string
  }
  /**
   * The runner's project root. This is the workspace that generation runs against.
   */
  root: string
  /**
   * The baseline every generation starts from.
   */
  config: {
    /**
     * The config path as the host gave it, relative to `root` unless absolute.
     */
    path: string
    /**
     * What the runner read out of the config file itself, so Studio can render the plugin editor
     * against the real file. Absent when the runner could not read it, or was not granted
     * `allowConfigEdit`.
     */
    file?: ConfigFileView
    /** Installed packages that ship a `kubb-extension.json`, including plugins the config does not use yet. */
    extensions?: Array<ExtensionEntry>
    /** Every entry the config exports, in source order. */
    configs: Array<ConfigEntryView>
  }
  permissions: RunnerPermissions
  /**
   * The signed {@link RunnerConnectInfo.challenge}, from a runner that holds a key.
   */
  signature?: string
}

export type DiskOutput = {
  run: { id: string }
  files: Array<string>
  hashes: Record<string, string>
}

/**
 * One `defineConfig(...)` entry as the runner uses it. Every option is a JSON copy: anything JSON cannot
 * hold, such as a function, is left out. A plugin defined in the project keeps its own `name`.
 */
export type ConfigEntryView = {
  name?: string
  /** The input file path or URL, without credentials. Omitted for an inline or parsed document. */
  input?: string
  /** The output directory as the entry gives it, relative to the project root unless absolute. */
  output: string
  /** The root `output` members Studio may set, as a JSON copy. */
  outputOptions?: object
  /**
   * The output directory's current file list, readable through `readFiles` without generating.
   * Absent when the host has not granted `allowRead`.
   */
  disk?: DiskOutput
  plugins: Array<{
    name: string
    options?: object
  }>
  adapter?: {
    name: string
    options?: object
  }
  parsers: Array<{
    name: string
    options?: object
  }>
}

/**
 * What a runner may do in the project it serves. Every one is off unless the host granted it.
 */
export type RunnerPermissions = {
  /**
   * Whether the runner writes generated files to disk.
   */
  allowWrite: boolean
  /**
   * Whether the runner runs the formatter, the linter, and `output.postGenerate` as child
   * processes after a generation.
   */
  allowExec: boolean
  /**
   * Whether the runner may change plugin options in the user's `kubb.config.ts`. Separate from
   * `allowWrite`, which covers generated output: this one edits a hand-authored source file.
   */
  allowConfigEdit: boolean
  /** Whether the runner may run `kubb add` in the project, which also edits `kubb.config.ts`. */
  allowAdd: boolean
  /** Whether the runner may run `kubb update` in the project, which installs newer extension versions and leaves `kubb.config.ts` alone. */
  allowUpdate: boolean
  /** Whether the runner may run `kubb remove` in the project, which edits `kubb.config.ts` and uninstalls packages. */
  allowRemove: boolean
  /** Whether the runner may keep the spec Studio sends: a document in `openapi.yaml` and `input` in `kubb.config.ts`. */
  allowInputEdit: boolean
  /**
   * Whether the runner shares existing output on connect and hands back file source through
   * `readFiles`.
   */
  allowRead: boolean
  /**
   * Whether the runner hands back the parsed spec: the Kubb AST in response to `readInput`, and the document it was
   * parsed from in response to `readDocument`.
   * Separate from `allowRead`, which covers generated files.
   */
  allowReadInput: boolean
}

/**
 * The keys of {@link RunnerPermissions}, such as the permission a refused request names.
 */
export const RunnerPermission = {
  READ: 'allowRead',
  READ_INPUT: 'allowReadInput',
  WRITE: 'allowWrite',
  CONFIG_EDIT: 'allowConfigEdit',
  ADD: 'allowAdd',
  UPDATE: 'allowUpdate',
  REMOVE: 'allowRemove',
  INPUT_EDIT: 'allowInputEdit',
  EXEC: 'allowExec',
} as const satisfies Record<string, keyof RunnerPermissions>
export type RunnerPermission = ValueOf<typeof RunnerPermission>

/**
 * Metadata part of `POST /v1/snapshots` (or `POST /api/snapshots`). The `tarball` part carries the packed package.
 */
export type SnapshotUploadMetadata = {
  /**
   * Stable CI identity, such as `gh:<repoId>:<pr>`. Snapshots with the same `id` share one CI runner.
   */
  id: string
  name: string
  packageName: string
  version: string
  /**
   * The commit the snapshot is built from, so the next one can name it as its base.
   */
  commit?: string
  /**
   * The `id` of another CI runner, such as the base branch's, to also compare with.
   */
  baseId?: string
  /**
   * The repository the CI run builds, as `owner/name` on GitHub. Absent on a provider the CLI reads none from.
   */
  repository?: string
  /**
   * The pull request the CI run belongs to. Absent on a branch run.
   */
  pullRequestNumber?: number
  /**
   * Content fingerprint per generated file, keyed by path relative to the project root.
   */
  hashes: Record<string, string>
  peerDependencies: Record<string, string>
}

/**
 * How a snapshot's files differ from an earlier snapshot of the same package.
 */
export type SnapshotChanges = {
  /**
   * The snapshot these changes are measured against, `null` when there is none to compare with.
   */
  base: { id: string; version: string | null; commit?: string; createdAt: string; number?: number } | null
  added: Array<string>
  changed: Array<string>
  removed: Array<string>
}

/**
 * {@link SnapshotChanges} against another CI runner. `baseFound` is `false` when Studio has no CI
 * runner with that id yet, and `true` when it has one without a snapshot of this package.
 */
export type BranchSnapshotChanges = SnapshotChanges & { baseFound: boolean }

/**
 * Response body of `POST /v1/snapshots` (or `POST /api/snapshots`): `{ snapshot: PublishedSnapshot }`.
 */
export type PublishedSnapshot = {
  id: string
  name: string | null
  version: string | null
  integrity: string | null
  runner: { id: string; name: string; slug: string | null }
  /**
   * Readable download path, often `/packages/{runnerSlug}/{name}.tgz`.
   */
  url: string
  snapshotIdUrl: string
  /**
   * Studio page of this snapshot, such as `/kubb-labs/petstore/182`. Absent from a Studio that does not send it.
   */
  webUrl?: string
  /**
   * The snapshot's sequence number on its CI runner, shown as `#182`. Absent from a Studio that does not send it.
   */
  number?: number
  createdAt: string
  expiresAt: string
  /**
   * What changed since the previous snapshot of this package on the same CI runner.
   */
  changes?: SnapshotChanges
  /**
   * What differs from the latest snapshot of the CI runner `baseId` names. Absent without a base.
   */
  branchChanges?: BranchSnapshotChanges
}
