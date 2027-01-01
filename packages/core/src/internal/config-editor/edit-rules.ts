import path from 'node:path'
import { isPackageName } from '../../manifest/manifest.ts'
import type { ExtensionKind } from '../../index.ts'
import { camelCase } from '@internals/utils'
import { formatters, linters } from '../../output/output-tools.ts'
import { extensionKinds, type InstalledExtensions, type OptionValue } from './config-edit.ts'

/** `@kubb/plugin-ts` becomes `plugin-ts`, the `name` Kubb plugin factories use. */
export function toPluginName(packageName: string): string {
  return packageName.split('/').pop() ?? packageName
}

/** `plugin-ts` becomes `@kubb/plugin-ts`, the inverse of {@link toPluginName}. A name outside the `plugin-` convention stays as it is. */
export function toPackageName(name: string): string {
  return name.startsWith('plugin-') ? `@kubb/${name}` : name
}

/** `@kubb/plugin-react-query` becomes `pluginReactQuery`, the export a plugin package uses by convention. */
export function toExportName(packageName: string): string {
  return camelCase(toPluginName(packageName))
}

const KUBB_PLUGIN_SPECIFIER = /^@kubb\/plugin-[\w.-]+$/

/** Only a `@kubb/plugin-*` package or an installed extension of `kind` may be imported, never a path or URL. */
export function isAllowedPlugin({
  packageName,
  extensions,
  kind = extensionKinds.plugin,
}: {
  packageName: string
  extensions: InstalledExtensions
  kind?: ExtensionKind
}): boolean {
  if (!isPackageName(packageName)) return false
  return (kind === extensionKinds.plugin && KUBB_PLUGIN_SPECIFIER.test(packageName)) || extensions.get(packageName)?.manifest.kind === kind
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** Whether `key` can be an option key without reaching the object's prototype. */
export function isSafeKey(key: string): boolean {
  return !UNSAFE_KEYS.has(key)
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

/** Whether `value` survives a JSON round trip, so an edit never writes a lossy copy into the file. */
export function isOptionValue(value: unknown): value is OptionValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isOptionValue)
  if (isPlainObject(value)) return Object.entries(value).every(([key, entry]) => isSafeKey(key) && isOptionValue(entry))

  return false
}

const FILE_EXTENSION = /^\.[a-z]+$/

/** The root `output` members Studio may set, with the values each takes. */
const OUTPUT_VALUES: Record<string, (value: unknown) => boolean> = {
  barrel: (value) => value === false || (isPlainObject(value) && Object.keys(value).length === 1 && (value.type === 'named' || value.type === 'all')),
  format: (value) => value === false || value === 'auto' || (typeof value === 'string' && Object.hasOwn(formatters, value)),
  lint: (value) => value === false || value === 'auto' || (typeof value === 'string' && Object.hasOwn(linters, value)),
  clean: (value) => typeof value === 'boolean',
  defaultBanner: (value) => value === false || value === 'simple' || value === 'full',
  // Maps a file extension to the one its relative imports get, such as `{ '.ts': '.js' }`. `''` drops it.
  extension: (value) =>
    isPlainObject(value) &&
    Object.entries(value).every(([key, entry]) => FILE_EXTENSION.test(key) && (entry === '' || (typeof entry === 'string' && FILE_EXTENSION.test(entry)))),
}

export function isOutputKey(key: string): boolean {
  return Object.hasOwn(OUTPUT_VALUES, key)
}

export function isOutputValue({ key, value }: { key: string; value: unknown }): boolean {
  return isOutputKey(key) && (OUTPUT_VALUES[key]?.(value) ?? false)
}

export function pickOutput<T>(output: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(output).filter(([key]) => isOutputKey(key)))
}

/**
 * Returns the first `output.path` in `value`, at any depth (`override` entries included), that is
 * absolute or climbs out of the folder it resolves against.
 */
export function findEscapingOutputPath(value: unknown): string | undefined {
  if (!Array.isArray(value) && !isPlainObject(value)) return undefined

  const output = isPlainObject(value) ? value.output : undefined
  if (isPlainObject(output) && typeof output.path === 'string') {
    const normalized = path.posix.normalize(output.path.replaceAll('\\', '/'))
    // Checked before normalizing, which turns `C:/../src` into `src`. A drive letter always leaves the folder.
    if (path.posix.isAbsolute(normalized) || /^[a-z]:/i.test(output.path) || normalized === '..' || normalized.startsWith('../')) return output.path
  }
  for (const entry of Object.values(value)) {
    const found = findEscapingOutputPath(entry)
    if (found !== undefined) return found
  }
  return undefined
}
