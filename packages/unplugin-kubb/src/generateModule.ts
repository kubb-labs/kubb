import { realpathSync } from 'node:fs'
import path from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import { createKubb, Diagnostics, type Hookable, type KubbHooks, type Output, type Plugin, type ProblemDiagnostic, type UserConfig } from '@kubb/core'
import { pluginBarrelName } from '@kubb/plugin-barrel'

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

/**
 * The real path of a config's `input` file, or `undefined` when `input` is not a path. A
 * relative `root` resolves from `cwd`, and `input` from `root`.
 */
export function resolveInput(config: UserConfig, cwd: string): string | undefined {
  return typeof config.input === 'string' ? toRealPath(path.resolve(cwd, config.root || '.', config.input)) : undefined
}

/**
 * The config whose `input` is `fileName`, else the first one without an `input`. A config for
 * another spec does not apply, so it returns `undefined` when no config fits. A relative `root`
 * resolves from `cwd`, and `input` from `root`.
 */
export function selectConfig({ configs, fileName, cwd }: { configs: Array<UserConfig>; fileName: string; cwd: string }): UserConfig | undefined {
  const matches = (config: UserConfig) => resolveInput(config, cwd) === toRealPath(fileName)

  return configs.find(matches) ?? configs.find((config) => config.input === undefined)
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
  hooks,
}: {
  /** Folder of the spec; relative imports in the module resolve from here. */
  root: string
  input: UserConfig['input']
  config: UserConfig
  hooks?: Hookable<KubbHooks>
}): Promise<{ text: string; errors: Array<ProblemDiagnostic>; sources: Array<string> }> {
  const adapter = config.adapter ?? adapterOas()
  const { diagnostics, files, sources } = await createKubb(
    {
      // v6 removed `security`. Core stops a config that still sets it, so it has to see the option.
      ...('security' in config && { security: config.security }),
      root,
      input,
      output: { path: '.', write: false, barrel: false, format: false, lint: false },
      adapter,
      plugins: (config.plugins ?? []).filter((plugin) => plugin.meta?.name !== pluginBarrelName).map(toModulePlugin),
    },
    { hooks },
  ).generate({ throwOnError: false })
  const errors = diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')
  // Files written elsewhere (a bundled client runtime) are left out; no output is an empty module.
  const modulePath = path.resolve(root, moduleFile)
  const text = errors.length ? '' : (files.find((file) => file.path === modulePath)?.text ?? '')

  return { text, errors, sources: sources ?? [] }
}
