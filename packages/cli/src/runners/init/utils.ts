import fs from 'node:fs'
import { glob } from 'node:fs/promises'
import path from 'node:path'
import { read, toPosixPath, write } from '@internals/utils'
import { Diagnostics, type ExtensionManifest, type RegistryEntry } from '@kubb/core'
import { providesByDefault } from '../../utils/capabilities.ts'
import { incompatibility } from '../../utils/registry.ts'

/** Minimal shape of `package.json` fields read during detection. */
type PackageJson = {
  /** The `packageManager` field from `package.json` (e.g. `"pnpm@9.0.0"`). */
  packageManager?: string
  scripts?: Record<string, string>
}

/**
 * What the selected plugins' `manifests` say is missing from the selection: a `dependencies`
 * entry, a `requires` capability no other selected plugin provides, or a `client` plugin next to a
 * `consumer`. Empty when nothing is missing. `optionalDependencies` are skipped, and a capability
 * counts only from a plugin that provides it with its default options, since `kubb init` writes those.
 * `available` holds the manifests to name as providers.
 */
export function missingPluginDependencies(manifests: Array<ExtensionManifest>, available: Array<ExtensionManifest>): Array<string> {
  const selected = manifests.map((manifest) => manifest.name)
  const hasClient = manifests.some((manifest) => manifest.role === 'client')
  const missingCapability = (manifest: ExtensionManifest, name: string) => {
    const providers = available.filter((other) => other.name !== manifest.name && providesByDefault({ manifest: other, name })).map((other) => other.name)
    return providers.length
      ? `${manifest.name} needs ${name}, from ${providers.join(' or ')}.`
      : `${manifest.name} needs ${name}, which no plugin provides with its default options.`
  }
  return manifests.flatMap((manifest) => [
    ...(manifest.dependencies ?? []).filter((name) => !selected.includes(name)).map((name) => `${manifest.name} needs ${name}.`),
    ...(manifest.requires ?? [])
      .filter((name) => !manifests.some((other) => other.name !== manifest.name && providesByDefault({ manifest: other, name })))
      .map((name) => missingCapability(manifest, name)),
    ...(manifest.role === 'consumer' && !hasClient ? [`${manifest.name} needs a client plugin, such as plugin-axios or plugin-fetch.`] : []),
  ])
}

async function readPackageJson(cwd: string): Promise<PackageJson> {
  try {
    return JSON.parse(await read(path.join(cwd, 'package.json'))) as PackageJson
  } catch {
    return {}
  }
}

const SPEC_FILE = /^(openapi|swagger)[\w.-]*\.(ya?ml|json)$/i
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage'])

/**
 * Finds OpenAPI spec files up to `depth` folders below `cwd`, shallowest first, as `./`-relative
 * paths. Skips hidden and build folders without walking them and returns at most `limit` files.
 */
export async function findSpecFiles(cwd: string, { depth = 3, limit = 20 }: { depth?: number; limit?: number } = {}): Promise<Array<string>> {
  const found: Array<string> = []
  const pattern = `{${Array.from({ length: depth + 1 }, (_, level) => '*/'.repeat(level)).join(',')}}*`
  // The extension stays out of the pattern so SPEC_FILE matches it case-insensitively. Dot folders are skipped by default.
  const files = glob(pattern, { cwd, exclude: (file) => file.split(path.sep).some((segment) => SKIPPED_DIRS.has(segment)) })
  for await (const file of files) if (SPEC_FILE.test(path.basename(file))) found.push(toPosixPath(file))
  return found
    .toSorted((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .slice(0, limit)
    .map((file) => `./${file}`)
}

/** The spec version and operation count, when the file states them. */
export type SpecInfo = { version?: string; operations?: number }

const SPEC_HEAD_BYTES = 256 * 1024
const METHOD = '(?:get|put|post|delete|options|head|patch|trace)'

/**
 * Reads the OpenAPI or Swagger version and counts the operations from the first 256 KB of the
 * file, so a large spec is never parsed. The count is left out when the file is longer.
 */
export async function readSpecInfo(file: string): Promise<SpecInfo> {
  const handle = await fs.promises.open(file)
  try {
    const buffer = Buffer.alloc(SPEC_HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, SPEC_HEAD_BYTES, 0)
    const head = buffer.toString('utf-8', 0, bytesRead)
    const complete = bytesRead < SPEC_HEAD_BYTES
    const version = head.match(/^\s*["']?(?:openapi|swagger)["']?\s*:\s*["']?(\d[\d.]*)/m)?.[1]
    // shortcut: counts method keys at any depth, so a schema property named `get` counts too; use the adapter when that matters.
    const methods = new RegExp(`^\\s*["']?${METHOD}["']?\\s*:\\s*(?:\\{|$)`, 'gm')
    return { version, operations: complete ? (head.match(methods)?.length ?? 0) : undefined }
  } finally {
    await handle.close()
  }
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
  const unknown = ids.filter((id) => !findPlugin({ plugins, id }))
  if (unknown.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginNotFound,
      severity: 'error',
      message: `Not in the Kubb registry: ${unknown.join(', ')}. Browse the plugins at https://kubb.dev/extensions.`,
      help: 'Use plugin ids from https://kubb.dev/extensions, such as plugin-ts or ts.',
    })

  const found = ids.map((id) => findPlugin({ plugins, id })!)
  const problems = found.flatMap((entry) => incompatibility(entry.manifest) ?? [])
  if (problems.length)
    throw new Diagnostics.Error({
      code: Diagnostics.code.incompatibleExtension,
      severity: 'error',
      message: problems.join('\n'),
      help: 'The registry has no version for your Kubb and Node.js versions yet. To set up the stable Kubb release, run `npx kubb@latest init`.',
    })

  return found
}

/** Adds `"generate": "kubb generate"` to the `package.json` scripts at `cwd`. Returns `false`, and changes nothing, when a `generate` script exists. */
export async function addGenerateScript(cwd: string): Promise<boolean> {
  const file = path.join(cwd, 'package.json')
  const source = await read(file)
  const packageJson = JSON.parse(source) as PackageJson
  if (packageJson.scripts?.generate !== undefined) return false
  const indent = source.match(/^[ \t]+/m)?.[0] ?? '  '
  const updated = { ...packageJson, scripts: { ...packageJson.scripts, generate: 'kubb generate' } }
  await write(file, JSON.stringify(updated, null, indent))
  return true
}

/** Reads the `generate` script from the `package.json` at `cwd`. */
export async function generateScript(cwd: string): Promise<string | undefined> {
  return (await readPackageJson(cwd)).scripts?.generate
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//.test(value)
}
