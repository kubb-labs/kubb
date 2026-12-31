import { realpathSync } from 'node:fs'
import path from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import { createKubb, Diagnostics, type Output, type Plugin, type ProblemDiagnostic, type UserConfig } from '@kubb/core'

// Every plugin writes to this one file, so Kubb merges their output and drops the imports between them.
const moduleFile = 'index.ts'

const toModulePlugin = (plugin: Plugin): Plugin => ({
  ...plugin,
  options: {
    ...plugin.options,
    // An explicit `mode: 'directory'` would otherwise survive and write under `index.ts/`.
    output: { ...(plugin.options as { output?: Output } | undefined)?.output, path: moduleFile, mode: 'file' },
    group: undefined,
  },
})

/**
 * The absolute path of `file` with symlinks resolved, or the plain absolute path when it does not exist.
 * Bundlers differ in whether a module id keeps a symlink, such as macOS's `/var` to `/private/var`.
 */
export function toRealPath(file: string): string {
  const resolved = path.resolve(file)
  try {
    return realpathSync(resolved)
  } catch {
    return resolved
  }
}

/** Whether a config names a spec. A JavaScript config can hold `null` or an empty string, which name none. */
export function hasInput(config: UserConfig): boolean {
  return config.input != null && config.input !== ''
}

/**
 * The real path of a config's `input` file, or `undefined` when `input` is not a path, such as a
 * URL, inline data, or an empty string. A relative `root` resolves from `cwd`, and `input` from `root`.
 */
export function resolveInput(config: UserConfig, cwd: string): string | undefined {
  if (typeof config.input !== 'string' || config.input === '' || /^https?:\/\//.test(config.input)) return undefined

  return toRealPath(path.resolve(cwd, config.root || '.', config.input))
}

/**
 * The config whose `input` is `fileName`, else the first one without an `input`. A config for
 * another spec does not apply, so it returns `undefined` when no config fits. A relative `root`
 * resolves from `cwd`, and `input` from `root`.
 */
export function selectConfig({ configs, fileName, cwd }: { configs: Array<UserConfig>; fileName: string; cwd: string }): UserConfig | undefined {
  const file = toRealPath(fileName)
  const matches = (config: UserConfig) => resolveInput(config, cwd) === file

  return configs.find(matches) ?? configs.find((config) => !hasInput(config))
}

/**
 * Generates the output of every plugin in `config` for one spec as one TypeScript module, without
 * writing files. Only `config`'s adapter and plugins are used. `text` is empty when `errors` is not.
 * The `*.openapi.yaml` loader and the `openapi-import` content mapper share it.
 */
export async function generateModule({
  root,
  input,
  config,
}: {
  /** Folder of the spec; relative imports in the module resolve from here. */
  root: string
  input: UserConfig['input']
  config: UserConfig
}): Promise<{ text: string; errors: Array<ProblemDiagnostic>; sources: Array<string> }> {
  const adapter = config.adapter ?? adapterOas()
  const { diagnostics, files, sources } = await createKubb({
    root,
    input,
    output: { path: '.', write: false, barrel: false, format: false, lint: false },
    adapter,
    plugins: (config.plugins ?? []).map(toModulePlugin),
  }).generate({ throwOnError: false })
  const errors = Diagnostics.errors(diagnostics)
  // Files written elsewhere (a bundled client runtime) are left out; no output is an empty module.
  const modulePath = path.resolve(root, moduleFile)
  const text = errors.length ? '' : (files.find((file) => file.path === modulePath)?.text ?? '')

  return { text, errors, sources: sources ?? [] }
}
