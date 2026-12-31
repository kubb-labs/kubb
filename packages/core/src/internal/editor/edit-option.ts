import type { CallExpression, ObjectExpression, Program } from '../../typescript/parser.ts'
import { nodeTypes } from './source-nodes.ts'
import { isOptionValue, toExportName } from './rules.ts'
import { appendItem, IDENTIFIER_PATTERN, printValue, type Quote, replaceText, wrapPath } from './text.ts'
import { type ConfigEdit, ConfigEditOperation, extensionKinds, type InstalledExtensions } from './config-edit.ts'
import type { ParsedConfig } from './find.ts'
import { findCalls, findConfigs, findDisabled, findProperty, getImports, getValue, isPlainProperty } from './find.ts'
import { addImport } from './add-import.ts'
import { declaredNames } from './declared-names.ts'
import type { EditResult } from './edit-result.ts'
import { removeAtPath, setAtPath } from './option-path.ts'

type OptionEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_OPTION | typeof ConfigEditOperation.REMOVE_OPTION }>

/** The adapter `defineConfig` applies when a config sets no `adapter`, as `defineConfig` in `kubb/config` and `applyDefaults` in `unplugin-kubb` do. */
export const DEFAULT_ADAPTER = '@kubb/adapter-oas'

function setOption({
  source,
  call,
  path,
  value,
  quote,
}: {
  source: string
  call: CallExpression
  path: Array<string>
  value: unknown
  quote: Quote
}): EditResult {
  if (!isOptionValue(value)) return { reason: 'the value is not a literal that can be written to a config file' }

  const options = call.arguments[0]
  if (!options) {
    const closing = call.end - 1
    if (source[closing] !== ')') return { reason: 'the factory call could not be located in the file' }
    return { source: replaceText(source, closing, closing, printValue(wrapPath(path, value), quote)) }
  }
  if (options.type !== nodeTypes.objectExpression) return { reason: 'the factory was not called with an object literal' }
  return setAtPath({ source, options, path, value, quote })
}

function removeOption(source: string, call: CallExpression, path: Array<string>): EditResult {
  const options = call.arguments[0]
  if (!options) return { source }
  if (options.type !== nodeTypes.objectExpression) return { reason: 'the factory was not called with an object literal' }
  return removeAtPath({ source, options, path })
}

export function editOption({
  source,
  parsed,
  config,
  edit,
  quote,
  extensions,
}: {
  source: string
  parsed: ParsedConfig
  config: ObjectExpression
  edit: Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_OPTION | typeof ConfigEditOperation.REMOVE_OPTION }>
  quote: Quote
  extensions: InstalledExtensions
}): EditResult {
  const kind = edit.kind ?? extensionKinds.plugin
  // A package can ship several factories, so prefer the export its manifest names.
  const calls = findCalls(parsed.program, config, kind).filter((entry) => entry.packageName === edit.plugin)
  const exportName = extensions.get(edit.plugin)?.manifest.export ?? toExportName(edit.plugin)
  const call = (calls.find((entry) => entry.exportName === exportName) ?? calls[0])?.call

  if (!call) {
    if (kind === extensionKinds.adapter) return writeDefaultAdapter({ source, parsed, config, edit, quote, extensions, exportName })
    const disabled = kind === extensionKinds.plugin && findDisabled(source, parsed, config).some((block) => block.packageName === edit.plugin)
    return { reason: disabled ? `${edit.plugin} is disabled, enable it first` : `${edit.plugin} is not in the ${kind}s array` }
  }

  if (edit.operation === ConfigEditOperation.SET_OPTION) return setOption({ source, call, path: edit.path, value: edit.value, quote })
  return removeOption(source, call, edit.path)
}

/**
 * An option of the default adapter in a config that sets no `adapter`, or sets it to `undefined` or `null`: the config
 * runs `adapterOas()` all the same, so setting an option writes that call with the option, and its import. Removing
 * one is a no-op, since the default already applies. Any other adapter would replace the one the config runs.
 */
function writeDefaultAdapter({
  source,
  parsed,
  config,
  edit,
  quote,
  extensions,
  exportName,
}: {
  source: string
  parsed: ParsedConfig
  config: ObjectExpression
  edit: OptionEdit
  quote: Quote
  extensions: InstalledExtensions
  exportName: string
}): EditResult {
  const empty = emptyAdapter(config)
  const refusal = defaultAdapterRefusal({ config, edit, extensions, empty: !!empty })
  if (refusal) return { reason: refusal }
  if (edit.operation === ConfigEditOperation.REMOVE_OPTION) return { source }
  if (!isOptionValue(edit.value)) return { reason: 'the value is not a literal that can be written to a config file' }

  const binding = adapterBinding({ program: parsed.program, plugin: edit.plugin, importName: exportName })
  if ('reason' in binding) return binding

  const call = `${exportName}(${printValue(wrapPath(edit.path, edit.value), quote)})`
  const next = empty ? replaceText(source, empty.start, empty.end, call) : appendItem(source, config, `adapter: ${call}`)
  if (binding.imported) return { source: next }
  // An import can sit after the config, so the insertion point comes from the changed source.
  const reparsed = findConfigs(next)
  if ('reason' in reparsed) return reparsed

  return { source: addImport({ source: next, parsed: reparsed, importNames: [exportName], moduleSpecifier: edit.plugin, quote }) }
}

/** Why the default adapter cannot be written into this config, or undefined when it can. */
function defaultAdapterRefusal({
  config,
  edit,
  extensions,
  empty,
}: {
  config: ObjectExpression
  edit: OptionEdit
  extensions: InstalledExtensions
  empty: boolean
}): string | undefined {
  const refusal = currentAdapterRefusal({ config, plugin: edit.plugin, empty })
  if (refusal || edit.operation === ConfigEditOperation.REMOVE_OPTION) return refusal
  if (extensions.get(edit.plugin)?.importable === false) {
    return `kubb.config.ts cannot import ${edit.plugin}: install it in the project at the version of kubb first`
  }

  return undefined
}

/** Why the config's own `adapter`, or what could set it, leaves no room for the default one. */
function currentAdapterRefusal({ config, plugin, empty }: { config: ObjectExpression; plugin: string; empty: boolean }): string | undefined {
  const current = empty ? undefined : getValue(config, 'adapter')
  // `adapter: myOas` or a ternary may well run this adapter, but only a factory call can be edited.
  if (current && current.type !== nodeTypes.callExpression) return 'kubb.config.ts sets adapter with code, so Kubb Studio does not change it'
  if (current || plugin !== DEFAULT_ADAPTER) return `${plugin} is not the config's adapter`
  // A spread or a computed key can set `adapter` where the file does not show it.
  if (config.properties.some((entry) => entry.type === nodeTypes.spreadElement || entry.computed)) {
    return 'a spread or computed key in the config could set the adapter'
  }

  return undefined
}

/** The value of `adapter: undefined` or `adapter: null`, which run the default adapter like no `adapter` at all. */
function emptyAdapter(config: ObjectExpression): { start: number; end: number } | undefined {
  const member = findProperty(config, 'adapter')?.member
  if (member?.type !== nodeTypes.property || !isPlainProperty(member)) return undefined
  const { value } = member
  const empty = (value.type === nodeTypes.literal && value.raw === 'null') || (value.type === nodeTypes.identifier && value.name === 'undefined')

  return empty ? { start: value.start, end: value.end } : undefined
}

/**
 * Whether the file imports `importName` from `plugin` already. Refused when the name is bound to something else:
 * another package, a default, namespace or type-only import, or a declaration in the file.
 */
function adapterBinding({ program, plugin, importName }: { program: Program; plugin: string; importName: string }): { imported: boolean } | { reason: string } {
  if (!IDENTIFIER_PATTERN.test(importName)) return { reason: `"${importName}" is not a valid import name` }

  const existing = getImports(program).get(importName)
  if (existing && existing.from !== plugin) return { reason: `${importName} is already imported from ${existing.from}` }
  if (existing) {
    const usable = existing.exported === importName && isValueImport({ program, local: importName })
    return usable ? { imported: true } : { reason: `${importName} is not imported as the ${importName} factory` }
  }
  if (declaredNames(program).has(importName)) return { reason: `${importName} is already declared in the config file` }

  return { imported: false }
}

/**
 * Whether `local` is a named value import, or a `require` binding. `getImports` reports default, namespace and
 * type-only imports like named ones.
 */
function isValueImport({ program, local }: { program: Program; local: string }): boolean {
  for (const statement of program.body) {
    if (statement.type !== nodeTypes.importDeclaration) continue
    const specifier = statement.specifiers.find((entry) => entry.local.name === local)
    if (!specifier) continue

    return specifier.type === nodeTypes.importSpecifier && statement.importKind !== 'type' && specifier.importKind !== 'type'
  }

  return true
}
