import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import * as nodeModule from 'node:module'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { configFileCandidates } from '@internals/shared'
import { isPathInside } from '@internals/utils'
import { LOCKFILE_NAME } from '@kubb/core'
import { digestAllEnv, digestEnv, type Stamp, type StampKey, stampPath, statEntry } from './check.ts'

/**
 * What loading the config read: the local files Node imported and the environment variables the config looked at.
 */
export type ConfigTrace = {
  files: Array<string>
  env: Stamp['env']
  /**
   * `true` when the config listed the environment, so any variable may matter to it.
   */
  listedEnv: boolean
}

// What an install rewrites, per package root. The same files `hashInputs` in `@kubb/core` reads its install state from.
const INSTALL_FILES = [
  'package.json',
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'node_modules/.modules.yaml',
  'node_modules/.package-lock.json',
  'node_modules/.yarn-state.yml',
  'node_modules/.yarn-integrity',
]

const WORKSPACE_MARKERS = ['pnpm-workspace.yaml', '.git']

const SCRIPT_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']

// A relative specifier in `import`, `export … from`, `import()` and `require()`.
const RELATIVE_SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])(\.{1,2}\/[^'"\n]+)\1/g

const MAX_LOCAL_FILES = 2000

type RegisterHooks = (hooks: { load: (url: string, context: unknown, nextLoad: (url: string, context: unknown) => unknown) => unknown }) => {
  deregister: () => void
}

/**
 * Runs `load` and records what it reads. `trace` is `undefined` on a runtime that cannot record it, and then no stamp
 * is written.
 *
 * A TypeScript config is transpiled outside Node's module loader, so its relative imports are read from the source by
 * {@link localImports} instead.
 *
 * @example
 * ```ts
 * const { result, trace } = await traceConfigLoad(() => loadConfigFile({ file, cli }))
 * ```
 */
export async function traceConfigLoad<T>(load: () => Promise<T>): Promise<{ result: T; trace: ConfigTrace | undefined }> {
  const { registerHooks } = nodeModule as { registerHooks?: RegisterHooks }
  if (!registerHooks) return { result: await load(), trace: undefined }

  const files = new Set<string>()
  const env = new Map<string, string | null>()
  let listedEnv = false
  const realEnv = process.env
  const record = (name: string | symbol) => {
    if (typeof name === 'string' && !env.has(name)) env.set(name, digestEnv({ name, value: realEnv[name] }))
  }
  const tracedEnv = new Proxy(realEnv, {
    get(target, name, receiver) {
      record(name)
      return Reflect.get(target, name, receiver)
    },
    has(target, name) {
      record(name)
      return Reflect.has(target, name)
    },
    ownKeys(target) {
      listedEnv = true
      return Reflect.ownKeys(target)
    },
  })

  const hooks = registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:') && !url.includes('/node_modules/')) files.add(fileURLToPath(url))
      return nextLoad(url, context)
    },
  })
  process.env = tracedEnv
  // Without this, `import { env } from 'node:process'` in a config keeps reading the real object.
  nodeModule.syncBuiltinESMExports()
  const traced = process.env === tracedEnv

  try {
    const result = await load()
    return { result, trace: traced ? { files: [...files], env: [...env], listedEnv } : undefined }
  } finally {
    process.env = realEnv
    nodeModule.syncBuiltinESMExports()
    hooks.deregister()
  }
}

function resolveLocal({ from, specifier }: { from: string; specifier: string }): string | undefined {
  const base = resolve(dirname(from), specifier)
  // `./file.js` in TypeScript source names `./file.ts`.
  const bare = base.replace(/\.[cm]?jsx?$/, '')
  const candidates = [
    base,
    ...SCRIPT_EXTENSIONS.flatMap((extension) => [`${base}${extension}`, `${bare}${extension}`]),
    ...SCRIPT_EXTENSIONS.map((extension) => join(base, `index${extension}`)),
  ]

  return candidates.find((candidate) => statSync(candidate, { throwIfNoEntry: false })?.isFile())
}

/**
 * `file` and every local file it imports through a relative path, followed as far as they go.
 *
 * @example
 * ```ts
 * localImports('/project/kubb.config.ts') // ['/project/kubb.config.ts', '/project/generators/client.tsx']
 * ```
 */
export function localImports(file: string): Array<string> {
  const seen = new Set<string>([file])
  for (const current of seen) {
    if (seen.size > MAX_LOCAL_FILES || !SCRIPT_EXTENSIONS.some((extension) => current.endsWith(extension))) continue
    let source: string
    try {
      source = readFileSync(current, 'utf8')
    } catch {
      continue
    }
    for (const match of source.matchAll(RELATIVE_SPECIFIER)) {
      const found = resolveLocal({ from: current, specifier: match[2]! })
      if (found) seen.add(found)
    }
  }

  return [...seen]
}

type Lock = { inputs?: Record<string, { sources?: Array<string> }>; files?: Record<string, unknown> }

function readLock(root: string): Lock | undefined {
  try {
    return JSON.parse(readFileSync(join(root, LOCKFILE_NAME), 'utf8')) as Lock
  } catch {
    return undefined
  }
}

// The folders between `root` and `file`. A file added to or removed from one of them changes its modification time.
function foldersOf({ file, root }: { file: string; root: string }): Array<string> {
  const folders: Array<string> = []
  for (let dir = dirname(file); dir !== root && isPathInside(dir, root); dir = dirname(dir)) folders.push(dir)

  return folders.length > 0 ? folders : [dirname(file)]
}

// The install files from `root` up to the workspace or repository root.
function installFiles(root: string): Array<string> {
  const files: Array<string> = []
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    files.push(...INSTALL_FILES.map((name) => join(dir, name)))
    if (dirname(dir) === dir || WORKSPACE_MARKERS.some((marker) => existsSync(join(dir, marker)))) return files
  }
}

// The config files `findConfigFile` looks for before it reaches `configPath`. One of them appearing changes the config that loads.
function earlierConfigs({ cwd, configPath }: { cwd: string; configPath: string }): Array<string> {
  const earlier: Array<string> = []
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    for (const candidate of configFileCandidates(dir)) {
      if (candidate === configPath) return earlier
      earlier.push(candidate)
    }
    if (dirname(dir) === dir) return earlier
  }
}

export type PrepareStampOptions = {
  cwd: string
  configPath: string
  /**
   * `true` when the config file was found by searching and not passed with `--config`.
   */
  searched: boolean
  /**
   * The `root` of every config of the run, relative to `cwd` when it is not absolute.
   */
  roots: ReadonlyArray<string | undefined>
  trace: ConfigTrace
  message: string | null
  env?: Record<string, string | undefined>
}

/**
 * Collects the stamp of the current state. Call it before the `kubb-lock.json` check and write the result only when
 * that check passes, so a file edited during the check never matches the stamp.
 *
 * Returns `undefined` when a config root has no `kubb-lock.json`.
 *
 * @example
 * ```ts
 * const stamp = prepareStamp({ cwd, configPath, searched, roots, trace, message })
 * if (stamp && (await Kubb.isUpToDate(config))) writeStamp({ cwd, argv, stamp })
 * ```
 */
export function prepareStamp({ cwd, configPath, searched, roots, trace, message, env = process.env }: PrepareStampOptions): Stamp | undefined {
  const paths = new Set<string>([...trace.files, ...localImports(configPath)])

  for (const root of new Set(roots.map((root) => resolve(cwd, root ?? '.')))) {
    const lock = readLock(root)
    if (!lock) return undefined

    paths.add(join(root, LOCKFILE_NAME))
    for (const { sources = [] } of Object.values(lock.inputs ?? {})) for (const source of sources) paths.add(resolve(root, source))
    for (const key of Object.keys(lock.files ?? {})) {
      const file = resolve(root, key)
      paths.add(file)
      for (const folder of foldersOf({ file, root })) paths.add(folder)
    }
    for (const file of installFiles(root)) paths.add(file)
  }

  const files: Stamp['files'] = []
  const absent = searched ? earlierConfigs({ cwd, configPath }) : []
  for (const path of paths) {
    const entry = statEntry(path)
    if (entry) files.push(entry)
    // A file the run read that is gone again would make every later check pass without it.
    else absent.push(path)
  }

  return { env: trace.env, allEnv: trace.listedEnv ? digestAllEnv(env) : null, files, absent, message }
}

/**
 * Writes `stamp` for this run. Does nothing when the project has no `node_modules` folder to keep it in, and a failed
 * write is ignored: the next run then takes the `kubb-lock.json` check again.
 */
export function writeStamp({ cwd, argv, stamp }: StampKey & { stamp: Stamp }): void {
  const file = stampPath({ cwd, argv })
  if (!file) return

  try {
    mkdirSync(dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, JSON.stringify(stamp))
    renameSync(temporary, file)
  } catch {
    // The stamp only saves time.
  }
}
