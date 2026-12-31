import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { gzipSync } from 'node:zlib'
import { MAX_BUILD_BYTES } from '@kubb/core/internal'
import { getErrorMessage, listAllFiles, read, writeRaw } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Loads the `Kubb.DiagnosticRegistry` entries of `@kubb/studio`, and no code.
import type {} from '@kubb/studio'
import type { InlineConfig } from 'tsdown'

// `@kubb/build` runs without `@kubb/studio`, so it takes only the type of the code.
export const BUILD_FAILED: Kubb.DiagnosticRegistry['studioBuildFailed'] = 'KUBB_STUDIO_BUILD_FAILED'

// `fixedExtension` emits the `.mjs`/`.cjs` the manifest names, whatever "type" the host's own package.json sets.
const BUILD_OPTIONS = {
  format: ['esm', 'cjs'],
  sourcemap: false,
  unbundle: true,
  report: false,
  logLevel: 'silent',
  fixedExtension: true,
} satisfies InlineConfig

// The declaration build needs a tsconfig that includes the files it compiles, which the project's own does not.
const DTS_TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    jsx: 'preserve',
    allowJs: true,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    types: [],
    rootDir: './package',
  },
  include: ['package'],
  exclude: ['package/dist'],
}

/** Generated files keyed by their path relative to the project root. */
export type BuildFiles = Record<string, string>

/** The `package.json` fields a build sets from the project. */
export type BuildPackage = { name: string; version: string; peerDependencies: Record<string, string> }

/** Maps a generated file to its path in the package, from its `src`/`dist` segment on, without `..` parts that could escape it. */
function packagePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/')
  const relativePath = normalized.match(/\/(?:src|dist)\/.*$/)?.[0] ?? normalized
  return relativePath
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/')
}

/** Splits a tar path into the 100-byte USTAR `name` and the 155-byte `prefix`, and throws for a path that fits neither. */
function splitEntryPath(path: string): { name: string; prefix: string } {
  if (Buffer.byteLength(path) <= 100) return { name: path, prefix: '' }
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
    const prefix = path.slice(0, i)
    const name = path.slice(i + 1)
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100) return { name, prefix }
  }
  throw new Diagnostics.Error({
    code: BUILD_FAILED,
    severity: 'error',
    message: `Build file path is too long for a tar entry: ${path}`,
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

/**
 * Compiles `entry` into `outDir` with the tsdown `@kubb/build` depends on, so the project needs none.
 * The project's own tsdown config is ignored. `cwd` keeps the project's tsconfig and build target.
 * `dtsTsconfig` is the tsconfig the declarations are built with.
 */
async function compile({ entry, outDir, dtsTsconfig }: { entry: Array<string>; outDir: string; dtsTsconfig: string }): Promise<void> {
  const { build } = await import('tsdown')
  try {
    await build({ ...BUILD_OPTIONS, config: false, cwd: process.cwd(), entry, outDir, dts: { tsconfig: dtsTsconfig } })
  } catch (error) {
    throw new Diagnostics.Error({
      code: BUILD_FAILED,
      severity: 'error',
      message: `Could not compile the build's dist files: ${getErrorMessage(error)}`,
    })
  }
}

/**
 * Packs generated files into a gzipped, npm-installable tarball: a `package/` root with the
 * generated sources, a tsdown-built `dist/` (esm + cjs, with declarations), and a `package.json` manifest.
 * Throws when the tarball is over the size Studio accepts.
 */
export async function pack({ files, packageInfo }: { files: BuildFiles; packageInfo: BuildPackage }): Promise<Buffer> {
  const sources = new Map<string, { name: string; content: string }>()
  for (const [name, content] of Object.entries(files)) {
    const path = packagePath(name)
    const owner = sources.get(path)?.name
    if (owner) {
      throw new Diagnostics.Error({
        code: BUILD_FAILED,
        severity: 'error',
        message: `Build has two generated files that sanitize to the same path "package/${path}": "${owner}" and "${name}"`,
        help: 'Rename one of the generated files, for example with a plugin resolver.',
      })
    }
    sources.set(path, { name, content })
  }
  const workDir = await mkdtemp(join(process.cwd(), '.kubb-build-'))
  const root = join(workDir, 'package')
  const dist = join(root, 'dist')
  const dtsTsconfig = join(workDir, 'tsconfig.json')

  try {
    await mkdir(dist, { recursive: true })
    await writeRaw(dtsTsconfig, JSON.stringify(DTS_TSCONFIG))
    await Promise.all(
      [...sources].map(async ([path, { content }]) => {
        await writeRaw(join(root, path), content)
      }),
    )
    const entry = [...sources.keys()].filter((path) => /\.(?:[cm]?[jt]sx?)$/.test(path)).map((path) => join(root, path))
    if (entry.length) await compile({ entry, outDir: dist, dtsTsconfig })
    const built = await listAllFiles(dist)
    // Only a root barrel produces a `dist/index.*` for `main`, `module`, and `exports['.']` to name.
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
    const tarball = gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]))
    if (tarball.length > MAX_BUILD_BYTES) {
      throw new Diagnostics.Error({
        code: BUILD_FAILED,
        severity: 'error',
        message: `The build is ${Math.ceil(tarball.length / 1024 / 1024)} MB, over the ${MAX_BUILD_BYTES / 1024 / 1024} MB limit`,
        help: 'Generate fewer files, for example with `include` or `exclude` on the plugins.',
      })
    }
    return tarball
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}
