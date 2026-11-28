import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { gzipSync } from 'node:zlib'
import { detectTool, getErrorMessage, mkdir, mkdtemp, read, rm, writeRaw } from '@internals/utils'
import { type Config, Diagnostics, fsStorage, type Hookable, Kubb, type KubbHooks, readInstalledPackages, resolveMeta } from '@kubb/core'
import { ofetch } from 'ofetch'
import { generationFailure, hashOf, relativeStoragePath } from './generations.ts'
import { MAX_SNAPSHOT_BYTES, type PublishedSnapshot, type SnapshotUploadMetadata } from './protocol.ts'
import { toPackageName } from './resolveConfig.ts'
import { runTool } from './runTool.ts'
import { defaultStudioUrl, publicApiUrl } from './url.ts'

const UPLOAD_TIMEOUT_MS = 120_000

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

  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
  // A redirect would forward the CI key and tarball to wherever it points.
  const { ok, status, _data } = await ofetch.raw<{ snapshot?: PublishedSnapshot; message?: string; data?: { upgradeUrl?: string } }>(url.href, {
    method: 'POST',
    headers: { 'x-api-key': apiKey },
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
  return snapshot
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isSnapshotChanges(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.base === null || isRecord(value.base)) &&
    isStringArray(value.added) &&
    isStringArray(value.changed) &&
    isStringArray(value.removed)
  )
}

// Checks the fields `kubb studio snapshot` prints, so a malformed answer fails here and not while printing.
function isPublishedSnapshot(value: unknown): value is PublishedSnapshot {
  return isRecord(value) && hasRequiredFields(value) && hasValidOptionalFields(value)
}

const isString = (value: unknown): value is string => typeof value === 'string'

const optional =
  (guard: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === undefined || guard(value)

function hasRequiredFields(value: Record<string, unknown>): boolean {
  return [value.id, value.url, value.snapshotIdUrl, value.expiresAt].every(isString) && isRecord(value.agent) && isString(value.agent.id)
}

function hasValidOptionalFields(value: Record<string, unknown>): boolean {
  return optional(isString)(value.webUrl) && optional(isSnapshotChanges)(value.changes) && optional(isSnapshotChanges)(value.branchChanges)
}
