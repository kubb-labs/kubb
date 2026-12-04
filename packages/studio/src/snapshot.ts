import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { gzipSync } from 'node:zlib'
import { isPlainObject } from '@internals/shared'
import { detectTool, getErrorMessage, mkdir, mkdtemp, read, rm, writeRaw } from '@internals/utils'
import { type Config, Diagnostics, fsStorage, type Hookable, Kubb, type KubbHooks, readInstalledPackages, resolveMeta } from '@kubb/core'
import { ofetch } from 'ofetch'
import { generationFailure, hashOf, relativeStoragePath } from './generations.ts'
import { MAX_SNAPSHOT_BYTES, type PublishedSnapshot, type SnapshotUploadMetadata } from './protocol.ts'
import { toPackageName } from './resolveConfig.ts'
import { runTool } from './runTool.ts'
import { defaultStudioUrl, publicApiUrl } from './url.ts'

const UPLOAD_TIMEOUT_MS = 120_000
// How long Studio gets to store a snapshot it accepted with a 202, so a CI job never waits on it forever.
const STORE_TIMEOUT_MS = 5 * 60_000
const POLL_TIMEOUT_MS = 30_000
const POLL_INTERVAL_MS = 2_000
const MIN_POLL_INTERVAL_MS = 1_000
const MAX_POLL_INTERVAL_MS = 30_000

// `fixedExtension` emits the `.mjs`/`.cjs` the manifest names, whatever "type" the host's own package.json sets.
const BUILD_OPTIONS = { format: ['esm', 'cjs'], dts: false, sourcemap: false, unbundle: true, report: false, logLevel: 'silent', fixedExtension: true }

// Plugins whose output a snapshot carries without depending on the plugin package.
const BUNDLED_DEPENDENCIES = ['@kubb/plugin-barrel']

export type SnapshotFiles = Record<string, string>
export type SnapshotPackage = { name: string; version: string; peerDependencies: Record<string, string> }

/**
 * Maps a generated file to its path in the package, from its `src`/`dist` segment on, without `..` parts that could escape it.
 */
function packagePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/')
  const relativePath = normalized.match(/\/(?:src|dist)\/.*$/)?.[0] ?? normalized
  return relativePath
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
}

/**
 * Splits a tar path into the 100-byte USTAR `name` and the 155-byte `prefix`, and throws for a path that fits neither.
 */
function splitEntryPath(path: string): { name: string; prefix: string } {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: '' }
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
    const prefix = path.slice(0, i)
    const name = path.slice(i + 1)
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) return { name, prefix }
  }
  throw new Diagnostics.Error({
    code: Diagnostics.code.snapshotFailed,
    severity: 'error',
    message: `Snapshot path is too long for a tar entry: ${path}`,
    help: 'Shorten the output path or the generated file names.',
  })
}

function header(path: string, size: number): Buffer {
  const { name, prefix } = splitEntryPath(path)
  const value = Buffer.alloc(512)
  value.write(name)
  value.write('0000644\0', 100)
  for (const offset of [108, 116, 265, 297]) value.write('0000000\0', offset)
  value.write(`${size.toString(8).padStart(11, '0')}\0`, 124)
  // npm's fixed mtime, so the same files always pack to the same integrity.
  value.write('03560116604\0', 136)
  value.fill(32, 148, 156)
  value.write('0', 156)
  value.write('ustar\0', 257)
  value.write('00', 263)
  value.write(prefix, 345)
  const checksum = value.reduce((sum, byte) => sum + byte, 0)
  value.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148)
  return value
}

/** Builds a snapshot's `dist` from the tsdown config file at `configFile`. */
export type BuildDist = (input: { configFile: string }) => Promise<void>

/** Runs the `tsdown` on PATH, such as the one kubb-labs/action installs. */
async function buildWithPath({ configFile }: { configFile: string }): Promise<void> {
  const { failed, output } = await runTool({ label: 'tsdown', command: 'tsdown', args: ['--config', configFile, '--logLevel', 'error'], cwd: process.cwd() })
  if (failed)
    throw new Diagnostics.Error({ code: Diagnostics.code.snapshotFailed, severity: 'error', message: `Could not build the snapshot's dist files: ${output}` })
}

/**
 * Returns the build for a snapshot's `dist`: the project's tsdown when it has one, else the `tsdown` on PATH. Throws when there is neither.
 */
export async function loadTsdown({ load = () => import('tsdown'), detect = () => detectTool(['tsdown']) } = {}): Promise<BuildDist> {
  try {
    const { build } = await load()
    return async ({ configFile }) => {
      await build({ config: configFile })
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND' || !(error as Error).message.includes("'tsdown'")) throw error
  }
  if (await detect()) return buildWithPath
  throw new Diagnostics.Error({
    code: Diagnostics.code.missingDependency,
    severity: 'error',
    message: "Missing dependency: tsdown. A snapshot builds its dist files with the project's tsdown or the one on PATH.",
    help: 'Run `npm i -D tsdown` in the project, or `npm i -g tsdown` in CI. kubb-labs/action installs it for you.',
  })
}

/**
 * Packs a generation's files into a gzipped, npm-installable tarball: a `package/` root with the
 * generated sources, a `tsdown`-built `dist/` (esm + cjs), and a `package.json` manifest.
 */
export async function createSnapshotPackage({ files, packageInfo }: { files: SnapshotFiles; packageInfo: SnapshotPackage }): Promise<Buffer> {
  const sources = new Map<string, { name: string; content: string }>()
  for (const [name, content] of Object.entries(files)) {
    const path = packagePath(name)
    const owner = sources.get(path)?.name
    if (owner)
      throw new Diagnostics.Error({
        code: Diagnostics.code.snapshotFailed,
        severity: 'error',
        message: `Snapshot has two generated files that sanitize to the same path "package/${path}": "${owner}" and "${name}"`,
        help: 'Rename one of the generated files, for example with a plugin resolver.',
      })
    sources.set(path, { name, content })
  }
  const workDir = await mkdtemp(join(tmpdir(), 'kubb-snapshot-'))
  const root = join(workDir, 'package')
  const dist = join(root, 'dist')

  try {
    await mkdir(dist, { recursive: true })
    await Promise.all(
      [...sources].map(async ([path, { content }]) => {
        await writeRaw(join(root, path), content)
      }),
    )
    const entry = [...sources.keys()].filter((path) => /\.(?:[cm]?[jt]sx?)$/.test(path)).map((path) => join(root, path))
    if (entry.length) {
      const build = await loadTsdown()
      // In place of any `tsdown.config.ts` the project has. `cwd` keeps the project's tsconfig and build target.
      const configFile = join(workDir, 'tsdown.config.mjs')
      await writeRaw(configFile, `export default ${JSON.stringify({ ...BUILD_OPTIONS, cwd: process.cwd(), entry, outDir: dist })}\n`)
      await build({ configFile })
    }
    const built = await fsStorage().readKeys(dist)
    // Only `@kubb/plugin-barrel` produces a `dist/index.*` for `main`, `module`, and `exports['.']` to name.
    const hasBarrel = built.includes('index.mjs') && built.includes('index.cjs')
    const manifest = {
      ...packageInfo,
      type: 'module',
      ...(hasBarrel ? { main: './dist/index.cjs', module: './dist/index.mjs' } : {}),
      // `exports` denies any subpath it does not list, so the wildcard keeps each generated file importable.
      exports: {
        ...(hasBarrel ? { '.': { import: './dist/index.mjs', require: './dist/index.cjs' } } : {}),
        './*': { import: './dist/*.mjs', require: './dist/*.cjs' },
      },
    }
    const entries = new Map<string, string>([
      ['package.json', JSON.stringify(manifest, null, 2)],
      ...[...sources].map(([path, { content }]) => [path, content] as const),
      ...(await Promise.all(built.map(async (key) => [`dist/${key}`, await read(join(dist, key))] as const))),
    ])
    const chunks = [...entries].flatMap(([path, content]) => {
      const bytes = Buffer.from(content)
      return [header(`package/${path}`, bytes.length), bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]
    })
    return gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]))
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

export type CreateSnapshotOptions = Omit<SnapshotUploadMetadata, 'hashes' | 'peerDependencies'> & {
  studioUrl?: string
  /**
   * Organization CI API key, sent as `x-api-key`.
   */
  apiKey: string
  /**
   * Every entry of the project's Kubb config, generated like `kubb generate`: formatter, linter, and `output.postGenerate` included.
   * One package holds the output of them all.
   */
  configs: Array<Config>
  hooks?: Hookable<KubbHooks>
  signal?: AbortSignal
}

/**
 * Generates the project, packs it as an npm tarball, and publishes it to Studio's snapshots route in one request.
 * When Studio stores the snapshot in the background, this also waits until it is stored, for five minutes at most.
 *
 * @example
 * ```ts
 * const { url } = await createSnapshot({ apiKey: process.env.KUBB_TOKEN!, configs, id: 'gh:123:pr-4', name: 'acme/api#4', packageName: '@acme/api', version: '1.0.0' })
 * ```
 */
export async function createSnapshot({
  studioUrl = defaultStudioUrl,
  apiKey,
  configs,
  hooks,
  signal,
  ...metadata
}: CreateSnapshotOptions): Promise<PublishedSnapshot> {
  // Resolved first, so a plaintext Studio URL is refused before anything is generated.
  const url = publicApiUrl({ studioUrl, path: '/snapshots' })
  const buildConfigs = configs.map((config) => ({ ...config, storage: fsStorage() }))
  const failures: Array<unknown> = []
  // Each package path with the file on disk it comes from.
  const sources = new Map<string, string>()
  // A failing entry does not stop the others, like `kubb generate`, so one run reports every failure.
  for await (const { success, error, diagnostics, files, kubb } of Kubb.generate(buildConfigs, { hooks, signal })) {
    if (!success) {
      failures.push(error ?? generationFailure(diagnostics))
      continue
    }
    const { root } = kubb.config
    for (const file of files) {
      const path = relativeStoragePath({ root, filePath: file.path })
      const source = resolve(root, path)
      const owner = sources.get(path)
      if (owner && owner !== source)
        throw new Diagnostics.Error({
          code: Diagnostics.code.snapshotFailed,
          severity: 'error',
          message: `Snapshot has two generated files at "${path}": "${owner}" and "${source}"`,
          help: 'Give the config entries the same `root`, or output paths that do not overlap.',
        })
      sources.set(path, source)
    }
  }
  // Nothing is published from a partial generation.
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, failures.map(getErrorMessage).join('\n'))

  const storage = fsStorage()
  const files = Object.fromEntries(
    await Promise.all(
      [...sources].map(async ([path, source]) => {
        const content = await storage.readItem(source)
        if (content === null)
          throw new Diagnostics.Error({
            code: Diagnostics.code.internalError,
            severity: 'error',
            message: `The generation listed ${path} but did not keep its content`,
          })
        return [path, content] as const
      }),
    ),
  )
  const pluginNames = [...new Set(configs.flatMap((config) => config.plugins.map((plugin) => resolveMeta(plugin).name)))]
  const roots = [...new Set(configs.map((config) => config.root))]
  const installed = (
    await Promise.all(roots.map((root) => readInstalledPackages({ root, packages: pluginNames.map(toPackageName), resolveFrom: ['kubb'] })))
  ).flat()
  // A third-party plugin is found by the manifest its package ships, as `@kubb/plugin-x` only names a built-in.
  const packageOf = (name: string) => installed.find(({ manifest }) => manifest?.kind === 'plugin' && manifest.name === name)?.package ?? toPackageName(name)
  const names = [...new Set(pluginNames.map(packageOf))]
  const peerDependencies = Object.fromEntries(installed.flatMap(({ package: name, version }) => (names.includes(name) && version ? [[name, version]] : [])))
  // The package would declare no version for a plugin that is not installed.
  const missing = names.filter((name) => !(name in peerDependencies) && !BUNDLED_DEPENDENCIES.includes(name))
  if (missing.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependencies: ${missing.join(', ')}`,
      help: 'Install the listed plugin packages in the project.',
    })

  const bytes = await createSnapshotPackage({ files, packageInfo: { name: metadata.packageName, version: metadata.version, peerDependencies } })
  if (bytes.length > MAX_SNAPSHOT_BYTES) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.snapshotFailed,
      severity: 'error',
      message: `The snapshot is ${Math.ceil(bytes.length / 1024 / 1024)} MB, over the ${MAX_SNAPSHOT_BYTES / 1024 / 1024} MB limit`,
      help: 'Generate fewer files, for example with `include` or `exclude` on the plugins.',
    })
  }

  const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))
  const body = new FormData()
  body.set('metadata', JSON.stringify({ ...metadata, hashes, peerDependencies } satisfies SnapshotUploadMetadata))
  body.set('tarball', new Blob([new Uint8Array(bytes)], { type: 'application/gzip' }), 'snapshot.tgz')

  const { published, status, headers } = await uploadSnapshot({ url, apiKey, body, signal })
  // A Studio that stores the snapshot in the request answers 201.
  if (status === 202) {
    const statusUrl = publicApiUrl({ studioUrl, path: `/snapshots/${encodeURIComponent(published.id)}` })
    await waitForStoredSnapshot({ url: statusUrl, apiKey, delay: pollDelay(headers), signal })
  }

  return published
}

/**
 * The wait a `Retry-After` header in seconds asks for, kept between one and 30 seconds. Two seconds without one.
 */
function pollDelay(headers: Headers): number {
  const retryAfter = headers.get('retry-after')?.trim()
  if (!retryAfter || !/^\d+$/.test(retryAfter)) return POLL_INTERVAL_MS

  return Math.min(Math.max(Number(retryAfter) * 1000, MIN_POLL_INTERVAL_MS), MAX_POLL_INTERVAL_MS)
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

type PollOptions = { url: URL; apiKey: string; deadline: number; signal?: AbortSignal }

/**
 * One status request. Resolves `true` once Studio stored the snapshot, or the wait the answer asks for while it is
 * still storing it. Throws a `Diagnostics.Error` when Studio answers anything else.
 */
async function pollSnapshot({ url, apiKey, deadline, signal }: PollOptions): Promise<true | number> {
  // No request runs past the deadline.
  const timeout = AbortSignal.timeout(Math.min(POLL_TIMEOUT_MS, deadline - Date.now()))
  // A redirect would forward the CI key to wherever it points.
  const response = await fetch(url, { headers: { 'x-api-key': apiKey }, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (response.status === 200 || response.status === 202) {
    // Only the status matters, not the body.
    await response.body?.cancel()
    return response.status === 200 || pollDelay(response.headers)
  }
  const data: unknown = await response.json().catch(() => undefined)
  const message = isPlainObject(data) && typeof data.message === 'string' ? `: ${data.message}` : ''
  throw new Diagnostics.Error({
    code: Diagnostics.code.inputRequestFailed,
    severity: 'error',
    message: `Kubb Studio did not store the snapshot (status ${response.status})${message}`,
    help: 'Try again later.',
  })
}

/**
 * Polls `GET /v1/snapshots/{id}` for a snapshot Studio accepted with a 202 until Studio has stored it. A poll that
 * fails to reach Studio or times out is retried, since the snapshot is already accepted. Throws when Studio answers
 * anything but 200 or 202, such as 409 for a failed run, and when the snapshot is not stored within five minutes.
 */
async function waitForStoredSnapshot({ url, apiKey, delay, signal }: { url: URL; apiKey: string; delay: number; signal?: AbortSignal }): Promise<void> {
  const deadline = Date.now() + STORE_TIMEOUT_MS
  let lastError: unknown

  // The last poll starts a second before the deadline, so a snapshot stored just before it still counts.
  for (let next = delay, left = STORE_TIMEOUT_MS; left > MIN_POLL_INTERVAL_MS; left = deadline - Date.now()) {
    signal?.throwIfAborted()
    await wait(Math.min(next, left - MIN_POLL_INTERVAL_MS), signal)

    const result = await pollSnapshot({ url, apiKey, deadline, signal }).catch((error: unknown) => {
      if (signal?.aborted || error instanceof Diagnostics.Error) throw error
      lastError = error
      return delay
    })
    if (result === true) return
    next = result
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.inputRequestFailed,
    severity: 'error',
    message: `Kubb Studio did not store the snapshot within ${STORE_TIMEOUT_MS / 60_000} minutes${lastError ? `: ${getErrorMessage(lastError)}` : ''}`,
    help: 'Try again later.',
  })
}

/**
 * Sends the snapshot and asks Studio to store it in the background, which Studio confirms with a 202.
 */
async function uploadSnapshot({
  url,
  apiKey,
  body,
  signal,
}: {
  url: URL
  apiKey: string
  body: FormData
  signal?: AbortSignal
}): Promise<{ published: PublishedSnapshot; status: number; headers: Headers }> {
  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
  // A redirect would forward the CI key and tarball to wherever it points.
  const { ok, status, headers, _data } = await ofetch.raw<{ snapshot?: PublishedSnapshot; message?: string; data?: { upgradeUrl?: string } }>(url.href, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, prefer: 'respond-async' },
    body,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ignoreResponseError: true,
  })
  if (!ok) {
    const upgrade = _data?.data?.upgradeUrl ? ` Upgrade at ${_data.data.upgradeUrl}.` : ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio refused the snapshot (status ${status})${_data?.message ? `: ${_data.message}` : ''}.${upgrade}`,
      help: 'Check the API key and your plan, then try again.',
    })
  }
  const snapshot: unknown = _data?.snapshot
  if (!isPublishedSnapshot(snapshot))
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio returned no snapshot (status ${status})`,
      help: 'Try again later.',
    })
  return { published: snapshot, status, headers }
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isOptionalChanges(value: unknown): boolean {
  if (value === undefined) return true
  return (
    isPlainObject(value) &&
    (value.base === null || isPlainObject(value.base)) &&
    isStringArray(value.added) &&
    isStringArray(value.changed) &&
    isStringArray(value.removed)
  )
}

// Checks the fields `kubb studio snapshot` prints, so a malformed answer fails here and not while printing.
function isPublishedSnapshot(value: unknown): value is PublishedSnapshot {
  if (!isPlainObject(value) || !isPlainObject(value.agent)) return false
  if (!isStringArray([value.id, value.url, value.snapshotIdUrl, value.expiresAt, value.agent.id])) return false
  if (value.webUrl !== undefined && typeof value.webUrl !== 'string') return false
  return isOptionalChanges(value.changes) && isOptionalChanges(value.branchChanges)
}
