import { existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { Diagnostics } from '../../diagnostics/diagnostics.ts'
import { isPlainObject } from '../config-editor/edit-rules.ts'

export const KUBB_CONFIG_FILENAME = 'kubb.config.ts' as const

/** File extensions a Kubb config file may use. */
export const CONFIG_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'] as const

// A config in one of these folders belongs to the folder above it.
const CONFIG_FOLDERS = ['.config', 'configs']
const SEARCH_FILES = ['', ...CONFIG_FOLDERS.map((folder) => `${folder}/`)].flatMap((prefix) => [`${prefix}.kubbrc`, `${prefix}kubb.config`])

/**
 * Every config file path the Kubb CLI checks in `dir`, in the order it checks them.
 */
export function configFileCandidates(dir: string): Array<string> {
  return SEARCH_FILES.flatMap((file) => CONFIG_EXTENSIONS.map((extension) => join(dir, `${file}${extension}`)))
}

/**
 * The first Kubb config file in `cwd` or the nearest parent folder that has one: `.kubbrc` before
 * `kubb.config`, the folder itself before its `.config/` and `configs/`, and {@link CONFIG_EXTENSIONS} in order.
 */
export function findConfigFile(cwd: string = process.cwd()): string | undefined {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    const found = configFileCandidates(dir).find((file) => existsSync(file))
    if (found || dirname(dir) === dir) return found
  }
}

/**
 * The project folder a config file belongs to: its own folder, or the folder above `.config/` or `configs/`.
 */
export function getConfigFolder(file: string): string {
  return CONFIG_FOLDERS.includes(basename(dirname(file))) ? dirname(dirname(file)) : dirname(file)
}

/**
 * Imports a config file and returns its default export. The caller passes it in, so `@kubb/core` does not
 * depend on jiti: `loadModule` of `@internals/utils`.
 */
export type LoadModule = (file: string, options: { default: true }) => Promise<unknown>

export type LoadConfigFileOptions = {
  /** Absolute path of the config file. */
  file: string
  /** Passed to the config when it exports a function. */
  cli: unknown
  /** Absolute folder each config `root` resolves from, in place of the folder the config belongs to. */
  root?: string | undefined
  loadModule: LoadModule
}

/**
 * Loads a Kubb config module, calls it with `cli` when it exports a function, and returns its
 * configs as a list, so a single config and a `defineConfig([...])` array read the same. Each
 * `root` resolves from the folder the config belongs to: the file's folder, or the folder above
 * `.config/` and `configs/`. A missing `root` becomes that folder, so the CLI, the bundler, and
 * an editor read the same paths wherever they run. A missing `plugins` becomes an empty list.
 * @throws {Diagnostics.Error} When the export is not a config object or a non-empty array of them.
 */
export async function loadConfigFile<T extends { root?: string | undefined; plugins?: Array<unknown> | undefined }>({
  file,
  cli,
  root,
  loadModule,
}: LoadConfigFileOptions): Promise<[T, ...Array<T>]> {
  const loaded = await loadModule(file, { default: true })
  const resolved: unknown = await (typeof loaded === 'function' ? loaded(cli) : loaded)
  const configs: Array<unknown> = Array.isArray(resolved) ? resolved : [resolved]
  if (!isConfigList<T>(configs)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidConfig,
      severity: 'error',
      message: `The config file ${file} must export a config object or a non-empty array of config objects, got ${describeExport(resolved)}.`,
      help: 'Export `defineConfig({ ... })` as the default export, or a function that returns one.',
      location: { kind: 'config' },
    })
  }
  const dir = root ?? getConfigFolder(file)
  const withRoot = (config: T): T => ({ ...config, root: resolve(dir, config.root ?? '.'), plugins: config.plugins ?? [] })
  const [first, ...rest] = configs
  return [withRoot(first), ...rest.map(withRoot)]
}

function isConfigList<T>(configs: Array<unknown>): configs is [T, ...Array<T>] {
  return configs.length > 0 && configs.every(isPlainObject)
}

function describeExport(value: unknown): string {
  if (Array.isArray(value)) return value.length === 0 ? 'an empty array' : 'an array with an entry that is not an object'
  if (value === null) return 'null'
  return typeof value === 'object' ? 'an object that is not a plain object' : typeof value
}
