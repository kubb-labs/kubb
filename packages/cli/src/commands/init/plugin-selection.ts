import { Diagnostics, type ExtensionManifest, type RegistryEntry } from '@kubb/core'
import { incompatibility } from '../../registry/registry.ts'

/**
 * What the selected plugins' `manifests` say is missing from the selection: a `dependencies`
 * entry, or a `client` plugin next to a `consumer`. Empty when nothing is missing.
 * `optionalDependencies` are skipped.
 */
export function missingPluginDependencies(manifests: Array<ExtensionManifest>): Array<string> {
  const selected = new Set(manifests.map((manifest) => manifest.name))
  const hasClient = manifests.some((manifest) => manifest.role === 'client')
  return manifests.flatMap((manifest) => [
    ...(manifest.dependencies ?? []).filter((name) => !selected.has(name)).map((name) => `${manifest.name} needs ${name}.`),
    ...(manifest.role === 'consumer' && !hasClient ? [`${manifest.name} needs a client plugin, such as plugin-axios or plugin-fetch.`] : []),
  ])
}

/** Finds a plugin by registry id, slug, or short name, so `ts`, `plugin-ts`, and `kubb-labs/plugin-ts` all match. */
function findPlugin({ plugins, id }: { plugins: Array<RegistryEntry>; id: string }): RegistryEntry | undefined {
  const ids = id.includes('/') ? [id] : [`kubb-labs/${id}`, `kubb-labs/plugin-${id}`]
  return plugins.find((entry) => ids.includes(entry.id))
}

/**
 * Finds the plugins for `ids`: the comma-separated `--plugins` value, or the defaults.
 *
 * @throws when an id is not in `plugins`, or its plugin does not support the running Kubb or Node.js version.
 */
export function resolvePlugins({ plugins, ids }: { plugins: Array<RegistryEntry>; ids: ReadonlyArray<string> }): Array<RegistryEntry> {
  const found: Array<RegistryEntry> = []
  const unknown: Array<string> = []
  for (const id of ids) {
    const plugin = findPlugin({ plugins, id })
    if (plugin) found.push(plugin)
    else unknown.push(id)
  }
  if (unknown.length) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginNotFound,
      severity: 'error',
      message: `Not in the Kubb registry: ${unknown.join(', ')}. Browse the plugins at https://kubb.dev/extensions.`,
      help: 'Use plugin ids from https://kubb.dev/extensions, such as plugin-ts or ts.',
    })
  }

  const problems = found.flatMap((entry) => incompatibility(entry.manifest) ?? [])
  if (problems.length) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleExtension,
      severity: 'error',
      message: problems.join('\n'),
      help: 'The registry has no version for your Kubb and Node.js versions yet. To set up the stable Kubb release, run `npx kubb@latest init`.',
    })
  }

  return found
}
