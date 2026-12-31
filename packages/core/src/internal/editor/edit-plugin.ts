import type { ObjectExpression, Program } from '../../typescript/parser.ts'
import { nodeTypes, parseSource } from './source-nodes.ts'
import { isAllowedPlugin, isOptionValue, toExportName } from './rules.ts'
import { appendItem, getPosition, IDENTIFIER_PATTERN, printValue, type Quote, removeItem, replaceText } from './text.ts'
import { type ConfigEdit, type ConfigEditOperation, extensionKinds, type InstalledExtensions } from './config-edit.ts'
import type { DisabledBlock, ParsedConfig } from './find.ts'
import { findCalls, findConfigEntry, findConfigs, findDisabled, getImports, getValue, importBindings, requireBindings } from './find.ts'
import { addImport } from './add-import.ts'
import type { EditResult } from './edit-result.ts'

type RemoveExtensionEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.REMOVE_EXTENSION }>

// Adding, disabling, and enabling plugins

/**
 * Adds a plugin to `plugins`. Replaying the same add is a no-op, while an import name taken by another package is an error.
 */
export function addPlugin({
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
  edit: Extract<ConfigEdit, { operation: typeof ConfigEditOperation.ADD_PLUGIN }>
  quote: Quote
  extensions: InstalledExtensions
}): EditResult {
  const kind = edit.kind ?? extensionKinds.plugin
  if (!isAllowedPlugin({ packageName: edit.plugin, extensions, kind })) {
    return { reason: `"${edit.plugin}" is not a @kubb/plugin-* package or an installed Kubb plugin` }
  }

  const importName = extensions.get(edit.plugin)?.manifest.export ?? toExportName(edit.plugin)
  if (!IDENTIFIER_PATTERN.test(importName)) return { reason: `"${importName}" is not a valid import name` }
  if (findCalls(parsed.program, config, kind).some((entry) => entry.packageName === edit.plugin)) {
    return { source }
  }

  const options = edit.options ?? {}
  if (!isOptionValue(options)) return { reason: 'the options are not literals that can be written to a config file' }

  const key = `${kind}s`
  const array = getValue(config, key)
  if (array?.type !== nodeTypes.arrayExpression) return { reason: `${key} is not an array literal` }

  const from = getImports(parsed.program).get(importName)?.from
  if (from && from !== edit.plugin) return { reason: `${importName} is already imported from ${from}` }

  // The array sits below the imports, so adding to it first leaves the import lines where they are.
  const call = `${importName}(${Object.keys(options).length ? printValue(options, quote) : ''})`
  const next = appendItem(source, array, call)

  return { source: from ? next : addImport({ source: next, parsed, importNames: [importName], moduleSpecifier: edit.plugin, quote }) }
}

/** One item per line, so a call can be commented out alone. Skipped when comments sit between items. */
function splitPlugins(source: string, config: ObjectExpression): string | undefined {
  const array = getValue(config, 'plugins')
  if (array?.type !== nodeTypes.arrayExpression) return undefined

  const items = array.elements.flatMap((element) => (element ? [element] : []))
  const { start, end } = array
  const gaps = [source.slice(start + 1, items[0]?.start ?? end - 1), ...items.map((item, index) => source.slice(item.end, items[index + 1]?.start ?? end - 1))]
  if (!items.length || gaps.some((gap) => !/^[\s,]*$/.test(gap))) return undefined

  const lineStart = source.lastIndexOf('\n', start - 1) + 1
  const indent = source.slice(lineStart).match(/^[ \t]*/)?.[0] ?? ''
  const lines = items.map((item) => `${indent}  ${source.slice(item.start, item.end)},`)

  return replaceText(source, array, `[\n${lines.join('\n')}\n${indent}]`)
}

// `shared-line` means splitting the plugins array onto separate lines can fix the refusal.
type DisableResult = { source: string } | { reason: string; code?: 'shared-line' }

function disablePlugin({ source, program, config, plugin }: { source: string; program: Program; config: ObjectExpression; plugin: string }): DisableResult {
  const call = findCalls(program, config).find((entry) => entry.packageName === plugin)?.call
  if (!call) return { reason: `${plugin} is not in the plugins array` }

  const start = getPosition(source, call.start)
  const end = getPosition(source, call.end)
  const lines = source.split('\n')
  const from = start.line - 1
  const to = end.line - 1
  const firstLine = lines[from] ?? ''

  // Only safe when the call sits alone on its lines: anything else on its first line, or on its last
  // line besides a trailing comma, would be swallowed into the comment and corrupt the file.
  if (firstLine.slice(0, start.column).trim() || !/^,?\s*$/.test((lines[to] ?? '').slice(end.column))) {
    return { reason: `${plugin} shares a line with other code, so it cannot be commented out safely`, code: 'shared-line' }
  }

  const indent = firstLine.match(/^\s*/)?.[0] ?? ''
  const commented = lines.slice(from, to + 1).map((line) => (line.trim() ? `${indent}// ${line.slice(indent.length)}` : `${indent}//`))
  lines.splice(from, commented.length, `${indent}// kubb:disabled ${plugin} ${commented.length}`, ...commented)

  return { source: lines.join('\n') }
}

/** Disables the plugin, first putting a one-line `plugins: [a(), b()]` (what `add-plugin` writes) on separate lines. */
export function disablePluginInConfig({
  source,
  parsed,
  config,
  edit,
}: {
  source: string
  parsed: ParsedConfig
  config: ObjectExpression
  edit: Extract<ConfigEdit, { operation: typeof ConfigEditOperation.DISABLE_PLUGIN }>
}): EditResult {
  const result = disablePlugin({ source, program: parsed.program, config, plugin: edit.plugin })
  if (!('reason' in result) || result.code !== 'shared-line') return result

  const split = splitPlugins(source, config)
  if (split === undefined) return result

  const reparsed = findConfigs(split)
  const reparsedConfig = 'reason' in reparsed ? undefined : findConfigEntry(reparsed.configs, edit.config)
  if ('reason' in reparsed || !reparsedConfig) return result

  return disablePlugin({ source: split, program: reparsed.program, config: reparsedConfig, plugin: edit.plugin })
}

export function enablePlugin({
  source,
  parsed,
  config,
  edit,
}: {
  source: string
  parsed: ParsedConfig
  config: ObjectExpression
  edit: Extract<ConfigEdit, { operation: typeof ConfigEditOperation.ENABLE_PLUGIN }>
}): EditResult {
  const { plugin } = edit
  const block = findDisabled(source, parsed, config).find((entry) => entry.packageName === plugin)
  if (!block) return { reason: `${plugin} is not disabled` }
  if (block.invalid) return { reason: `${plugin} cannot be enabled safely: ${block.invalid}` }

  const lines = source.split('\n')
  lines.splice(block.line - 1, block.end - block.line + 1, ...block.code)
  return { source: lines.join('\n') }
}

// Removing extensions

/** Drops the import statements of `packageName` once nothing else in the file uses their names. */
function removeUnusedImports(source: string, packageName: string): string {
  const parsed = parseSource(source)
  if ('reason' in parsed) return source

  // From the last statement up, so the offsets of the earlier ones stay valid.
  return parsed.program.body.reduceRight((current, statement) => {
    const bindings =
      statement.type === nodeTypes.importDeclaration
        ? importBindings(statement)
        : statement.type === nodeTypes.variableDeclaration
          ? requireBindings(statement)
          : []
    if (!bindings.length || bindings.some(([, { from }]) => from !== packageName)) return current

    const rest = replaceText(current, statement)
    if (bindings.some(([local]) => new RegExp(`(?<![\\w$])${local.replaceAll('$', '\\$')}(?![\\w$])`).test(rest))) return current

    const lineStart = current.lastIndexOf('\n', statement.start - 1) + 1
    const lineEnd = current.indexOf('\n', statement.end)
    const after = lineEnd === -1 ? current.length : lineEnd + 1
    // At the top of the file, the blank line after the import goes too, so the file does not start with one.
    return replaceText(current, { start: lineStart, end: lineStart === 0 && current[after] === '\n' ? after + 1 : after })
  }, source)
}

function removeDisabled({ source, block, plugin }: { source: string; block: DisabledBlock; plugin: string }): EditResult {
  if (block.invalid) return { reason: `${plugin} cannot be removed safely: ${block.invalid}` }
  const lines = source.split('\n')
  lines.splice(block.line - 1, block.end - block.line + 1)
  return { source: lines.join('\n') }
}

type RemoveStep = { source: string; parsed: ParsedConfig; config: ObjectExpression; edit: RemoveExtensionEdit }

function removeCall({ source, parsed, config, edit }: RemoveStep): EditResult | undefined {
  const kind = edit.kind ?? extensionKinds.plugin
  const array = getValue(config, `${kind}s`)
  const found = findCalls(parsed.program, config, kind).find((entry) => entry.packageName === edit.plugin)
  if (!found || array?.type !== nodeTypes.arrayExpression) return undefined
  const elements = array.elements.filter((element) => element !== null)
  return { source: removeItem(source, array, elements.indexOf(found.call)) }
}

function removeNext(step: RemoveStep): EditResult | undefined {
  const { source, parsed, config, edit } = step
  const isPlugin = (edit.kind ?? extensionKinds.plugin) === extensionKinds.plugin
  const block = isPlugin ? findDisabled(source, parsed, config).find((entry) => entry.packageName === edit.plugin) : undefined
  // Before the calls: removing the last call rewrites the array, and the marker with it.
  if (block?.invalid) return removeDisabled({ source, block, plugin: edit.plugin })
  return removeCall(step) ?? (block && removeDisabled({ source, block, plugin: edit.plugin }))
}

/**
 * Removes every call of a plugin package, and the block `disable-plugin` commented out, then its
 * unused imports. Removing what the config does not hold is a no-op.
 */
export function removeExtension(source: string, edit: Extract<ConfigEdit, { operation: typeof ConfigEditOperation.REMOVE_EXTENSION }>): EditResult {
  let current = source

  // One call at a time, re-parsing in between, since each removal moves the ones after it.
  for (;;) {
    const parsed = findConfigs(current)
    if ('reason' in parsed) return parsed
    const config = findConfigEntry(parsed.configs, edit.config)
    if (!config) return { reason: `no config entry found for ${JSON.stringify(edit.config)}` }

    const removed = removeNext({ source: current, parsed, config, edit })
    if (!removed) return { source: current === source ? source : removeUnusedImports(current, edit.plugin) }
    if ('reason' in removed) return removed
    current = removed.source
  }
}
