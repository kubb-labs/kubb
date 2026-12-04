import { getErrorMessage, memo, read, writeRaw } from '@internals/utils'
import {
  type CallExpression,
  type Expression,
  type ObjectExpression,
  type Program,
  type RestElement,
  type VariableDeclaration,
  nodeTypes,
  parseSource,
} from './ast.ts'
import { findEscapingOutputPath, isAllowedPlugin, isOptionValue, isOutputKey, isOutputValue, isSafeKey, toExportName } from './rules.ts'
import { appendItem, getPosition, IDENTIFIER_PATTERN, printKey, printValue, quotes, type Quote, removeItem, replaceText, wrapPath } from './text.ts'
import { type ConfigEdit, ConfigEditOperation, type ConfigEditOutcome, extensionKinds, type InstalledExtensions, type OptionValue } from './types.ts'
import type { DisabledBlock, ParsedConfig } from './find.ts'
import {
  detectQuote,
  findCalls,
  findConfigEntry,
  findConfigs,
  findDisabled,
  findProperty,
  getImports,
  getOutput,
  getValue,
  importBindings,
  isImportStatement,
  isOverridden,
  isPlainProperty,
  moduleKinds,
  readLiteral,
  requireBindings,
} from './find.ts'

const OPERATIONS = new Set<string>(Object.values(ConfigEditOperation))
const OPTION_OPERATIONS = new Set<string>([ConfigEditOperation.SET_OPTION, ConfigEditOperation.REMOVE_OPTION])
const OUTPUT_OPERATIONS = new Set<string>([ConfigEditOperation.SET_OUTPUT, ConfigEditOperation.REMOVE_OUTPUT])
const KINDS = new Set<string>(Object.values(extensionKinds))

type EditResult = { source: string } | { reason: string }
type OutputEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_OUTPUT | typeof ConfigEditOperation.REMOVE_OUTPUT }>
type OptionEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_OPTION | typeof ConfigEditOperation.REMOVE_OPTION }>
type AddPluginEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.ADD_PLUGIN }>
type DisablePluginEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.DISABLE_PLUGIN }>
type RemoveExtensionEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.REMOVE_EXTENSION }>

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/** Edits cross the wire, so their shape is checked before anything reads them. */
function validateEdit(edit: ConfigEdit): string | undefined {
  const { operation, plugin, config, path, kind, input, value, options } = (typeof edit === 'object' && edit !== null ? edit : {}) as Record<string, unknown>

  if (typeof operation !== 'string' || !OPERATIONS.has(operation)) return `unknown operation ${JSON.stringify(operation)}`
  if (config !== undefined && typeof config !== 'string' && !Number.isSafeInteger(config)) return 'config must name an entry or give its index'

  if (operation === ConfigEditOperation.SET_INPUT) {
    return typeof input === 'string' && input.trim() !== '' ? undefined : 'the edit names no input'
  }

  const isOption = OPTION_OPERATIONS.has(operation)
  const isOutput = OUTPUT_OPERATIONS.has(operation)

  if (!isOutput && !isNonEmptyString(plugin)) return 'the edit names no plugin'

  // The next generation writes there, so an edit may only point a plugin inside the output folder.
  const written =
    operation === ConfigEditOperation.SET_OPTION && Array.isArray(path) ? path.reduceRight<unknown>((inner, key) => ({ [String(key)]: inner }), value) : options
  const escaping = findEscapingOutputPath(written)
  if (escaping !== undefined) return `output.path ${JSON.stringify(escaping)} resolves outside the output folder`

  if (kind !== undefined) {
    if (typeof kind !== 'string' || !KINDS.has(kind)) return `unknown kind ${JSON.stringify(kind)}`
    const takesKind = operation === ConfigEditOperation.ADD_PLUGIN || operation === ConfigEditOperation.REMOVE_EXTENSION
    if (takesKind && kind === extensionKinds.adapter) return `${operation} takes a plugin or a parser, since a config has one adapter`
    if (!isOption && !takesKind) return `${operation} edits the plugins array, so it takes no kind`
  }

  if (!isOption && !isOutput) return undefined

  if (!Array.isArray(path) || !path.every(isNonEmptyString)) return 'path must be a list of option names'
  if (path.length === 0) return 'no option path given'

  const unsafe = path.find((key) => !isSafeKey(key))
  if (unsafe !== undefined) return `${unsafe} cannot be used as an option name`

  if (isOutput && !isOutputKey(path[0]!)) return `output.${path[0]} can only be changed in the config file`

  return undefined
}

// Editing options

type FoundPath = { object: ObjectExpression; index: number; value: Expression } | { object: ObjectExpression; missing: number } | { reason: string }

/** Follows `path` to its literal, or to the first missing key. Refuses a value set in code. */
function findPath(options: ObjectExpression, path: Array<string>): FoundPath {
  let object = options

  for (const [depth, key] of path.entries()) {
    const found = findProperty(object, key)
    if (!found) return { object, missing: depth }
    if (isOverridden(object, found.index)) {
      return { reason: `${path.slice(0, depth + 1).join('.')} can be overridden by a spread after it, so it is customized in code` }
    }

    const { member, index } = found
    const isLast = depth === path.length - 1
    if (isLast) {
      return member.type === nodeTypes.property && readLiteral(member.value) !== undefined
        ? { object, index, value: member.value }
        : { reason: `${path.join('.')} is customized in code` }
    }
    if (member.type !== nodeTypes.property || member.value.type !== nodeTypes.objectExpression) {
      return { reason: `${key} is not an object, so ${path.join('.')} cannot be reached` }
    }
    object = member.value
  }
  return { reason: 'no option path given' }
}

function setAtPath({
  source,
  options,
  path,
  value,
  quote,
}: {
  source: string
  options: ObjectExpression
  path: Array<string>
  value: OptionValue
  quote: Quote
}): EditResult {
  const target = findPath(options, path)
  if ('reason' in target) return target
  if ('missing' in target) {
    const [key, ...rest] = path.slice(target.missing)
    return { source: appendItem(source, target.object, `${printKey(key!, quote)}: ${printValue(wrapPath(rest, value), quote)}`) }
  }
  return { source: replaceText(source, target.value.start, target.value.end, printValue(value, quote)) }
}

function removeAtPath({ source, options, path }: { source: string; options: ObjectExpression; path: Array<string> }): EditResult {
  const target = findPath(options, path)
  if ('reason' in target) return target
  if ('missing' in target) return { source }
  return { source: removeItem(source, target.object, target.index) }
}

function setOption(source: string, call: CallExpression, path: Array<string>, value: unknown, quote: Quote): EditResult {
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

function editOption({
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
  edit: OptionEdit
  quote: Quote
  extensions: InstalledExtensions
}): EditResult {
  const kind = edit.kind ?? extensionKinds.plugin
  // A package can ship several factories (`parserTs`, `parserTsx`), so prefer the export its manifest names.
  const calls = findCalls(parsed.program, config, kind).filter((entry) => entry.packageName === edit.plugin)
  const exportName = extensions.get(edit.plugin)?.manifest.export ?? toExportName(edit.plugin)
  const call = (calls.find((entry) => entry.exportName === exportName) ?? calls[0])?.call

  if (!call) {
    if (kind === extensionKinds.adapter) return writeDefaultAdapter({ source, parsed, config, edit, quote, extensions, exportName })
    const disabled = kind === extensionKinds.plugin && findDisabled(source, parsed, config).some((block) => block.packageName === edit.plugin)
    return { reason: disabled ? `${edit.plugin} is disabled, enable it first` : `${edit.plugin} is not in the ${kind}s array` }
  }

  if (edit.operation === ConfigEditOperation.SET_OPTION) return setOption(source, call, edit.path, edit.value, quote)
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
  if (extensions.get(edit.plugin)?.importable === false)
    return `kubb.config.ts cannot import ${edit.plugin}: install it in the project at the version of kubb first`

  return undefined
}

/** Why the config's own `adapter`, or what could set it, leaves no room for the default one. */
function currentAdapterRefusal({ config, plugin, empty }: { config: ObjectExpression; plugin: string; empty: boolean }): string | undefined {
  const current = empty ? undefined : getValue(config, 'adapter')
  // `adapter: myOas` or a ternary may well run this adapter, but only a factory call can be edited.
  if (current && current.type !== nodeTypes.callExpression) return 'kubb.config.ts sets adapter with code, so Kubb Studio does not change it'
  if (current || plugin !== DEFAULT_ADAPTER) return `${plugin} is not the config's adapter`
  // A spread or a computed key can set `adapter` where the file does not show it.
  if (config.properties.some((entry) => entry.type === nodeTypes.spreadElement || entry.computed))
    return 'a spread or computed key in the config could set the adapter'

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

/** The names the file declares at its top level, exported or not: variables, functions, classes, enums, namespaces. */
function declaredNames(program: Program): Set<string> {
  return new Set(
    program.body.flatMap((statement) => [
      ...namesOf(statement.type === nodeTypes.exportNamedDeclaration ? statement.declaration : statement),
      ...nestedVarNames(statement),
    ]),
  )
}

type Statement = Program['body'][number]

/**
 * The names a `var` declares inside a block, branch or loop of a top-level statement. `var` binds them for the whole
 * module, unlike `let` and `const`. A function body has its own scope, so it is not entered.
 */
function nestedVarNames(statement: Statement | null | undefined): Array<string> {
  return childStatements(statement).flatMap((child) => [
    ...(child.type === nodeTypes.variableDeclaration && child.kind === 'var' ? child.declarations.flatMap((declarator) => patternNames(declarator.id)) : []),
    ...nestedVarNames(child),
  ])
}

// The statements directly inside a block, branch, loop, `try`, `switch` or label, including a loop's `var` head.
function childStatements(statement: Statement | null | undefined): Array<Statement> {
  if (!statement || statement.type === nodeTypes.functionDeclaration) return []
  const node = statement as Statement & Partial<Record<'body' | 'consequent' | 'alternate' | 'block' | 'finalizer' | 'init' | 'left', unknown>>
  const children = [node.body, node.consequent, node.alternate, node.block, node.finalizer, node.init, node.left]
  if (statement.type === 'TryStatement') children.push(statement.handler?.body)
  if (statement.type === 'SwitchStatement') children.push(...statement.cases.flatMap((entry) => entry.consequent))

  return children.flatMap((child) => (Array.isArray(child) ? child : [child])).filter(isNestedStatement)
}

// Statements and blocks to look through, leaving out functions and classes, which scope their own `var`.
function isNestedStatement(node: unknown): node is Statement {
  if (!node || typeof node !== 'object' || !('type' in node) || typeof node.type !== 'string') return false

  return node.type.endsWith('Statement') || node.type === nodeTypes.variableDeclaration
}

// Declarations that bind the one name in their `id`.
const NAMED_DECLARATIONS = new Set<string>([
  nodeTypes.functionDeclaration,
  nodeTypes.classDeclaration,
  nodeTypes.tSEnumDeclaration,
  nodeTypes.tSModuleDeclaration,
  nodeTypes.tSImportEqualsDeclaration,
])

function namesOf(declaration: Program['body'][number] | null | undefined): Array<string> {
  if (declaration?.type === nodeTypes.variableDeclaration) return declaration.declarations.flatMap((declarator) => patternNames(declarator.id))
  if (!declaration || !NAMED_DECLARATIONS.has(declaration.type) || !('id' in declaration)) return []
  const { id } = declaration

  return id?.type === nodeTypes.identifier ? [id.name] : []
}

type BindingPattern = VariableDeclaration['declarations'][number]['id']
// An array or rest pattern can also assign to a member expression, such as `[a.b] = list`, which declares no name.
type PatternNode = BindingPattern | RestElement | Extract<BindingPattern, { type: typeof nodeTypes.arrayPattern }>['elements'][number]

/** The names a binding pattern declares: `a`, or each name in `{ a, b: c }`, `[d, ...e]` and `f = 1`. */
function patternNames(pattern: PatternNode): Array<string> {
  if (!pattern) return []
  if (pattern.type === nodeTypes.identifier) return [pattern.name]
  if (pattern.type === nodeTypes.objectPattern) {
    return pattern.properties.flatMap((entry) => patternNames(entry.type === nodeTypes.restElement ? entry : entry.value))
  }
  if (pattern.type === nodeTypes.arrayPattern) return pattern.elements.flatMap((element) => patternNames(element))
  if (pattern.type === nodeTypes.assignmentPattern) return patternNames(pattern.left)

  return pattern.type === nodeTypes.restElement ? patternNames(pattern.argument) : []
}

// Editing the config's own fields

function setInput(source: string, config: ObjectExpression, input: string, quote: Quote): EditResult {
  const value = printValue(input, quote)
  const found = findProperty(config, 'input')
  if (!found) return { source: appendItem(source, config, `input: ${value}`) }
  if (found.member.type !== nodeTypes.property || !isPlainProperty(found.member)) return { reason: 'input is not a plain property' }
  if (isOverridden(config, found.index)) return { reason: 'a spread after input could override it' }
  return { source: replaceText(source, found.member.value.start, found.member.value.end, value) }
}

function editOutput({ source, config, edit, quote }: { source: string; config: ObjectExpression; edit: OutputEdit; quote: Quote }): EditResult {
  const output = getOutput(config)
  if ('reason' in output) return output
  if (edit.operation === ConfigEditOperation.REMOVE_OUTPUT) return removeAtPath({ source, options: output.object, path: edit.path })

  const [key, ...rest] = edit.path
  if (!isOptionValue(edit.value) || !isOutputValue({ key: key!, value: wrapPath(rest, edit.value) }))
    return { reason: `the value is not one output.${key} takes` }
  return setAtPath({ source, options: output.object, path: edit.path, value: edit.value, quote })
}

// Adding, disabling, and enabling plugins

/** Adds the import after the last one, matching its semicolon style. */
function addImport({
  source,
  parsed,
  importNames,
  moduleSpecifier,
  quote,
}: {
  source: string
  parsed: ParsedConfig
  importNames: Array<string>
  moduleSpecifier: string
  quote: Quote
}): string {
  const lastImport = parsed.program.body.findLast((node) => isImportStatement(node, parsed.kind))
  const afterLine = lastImport ? getPosition(source, lastImport.end).line : 0
  const lines = source.split('\n')

  const semicolon = afterLine > 0 && lines[afterLine - 1]?.trimEnd().endsWith(';') ? ';' : ''
  const specifier = `${quote}${moduleSpecifier}${quote}`
  const statement =
    parsed.kind === moduleKinds.esm ? `import { ${importNames.join(', ')} } from ${specifier}` : `const { ${importNames.join(', ')} } = require(${specifier})`

  lines.splice(afterLine, 0, `${statement}${semicolon}`)
  if (afterLine === 0) lines.splice(1, 0, '')

  return lines.join('\n')
}

/** The adapter `defineConfig` applies when a config sets no `adapter`, as `applyDefaults` in `../defaults.ts` does. */
export const DEFAULT_ADAPTER = '@kubb/adapter-oas'

/**
 * The parsers `defineConfig` applies when a config sets no `parsers`, by import name. Adding a parser
 * to such a config writes these too, or the new array would replace them.
 */
const DEFAULT_PARSERS = [
  { importName: 'parserTs', packageName: '@kubb/parser-ts' },
  { importName: 'parserTsx', packageName: '@kubb/parser-ts' },
  { importName: 'parserMd', packageName: '@kubb/parser-md' },
] as const

/**
 * Adds a plugin to `plugins`, or with `kind: 'parser'` a parser to `parsers`. Replaying the same add
 * is a no-op, while an import name taken by another package is an error.
 */
function addPlugin({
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
  edit: AddPluginEdit
  quote: Quote
  extensions: InstalledExtensions
}): EditResult {
  const kind = edit.kind ?? extensionKinds.plugin
  const isParser = kind === extensionKinds.parser
  if (!isAllowedPlugin({ packageName: edit.plugin, extensions, kind })) {
    return {
      reason: isParser ? `"${edit.plugin}" is not an installed Kubb parser` : `"${edit.plugin}" is not a @kubb/plugin-* package or an installed Kubb plugin`,
    }
  }

  const importName = extensions.get(edit.plugin)?.manifest.export ?? toExportName(edit.plugin)
  if (!IDENTIFIER_PATTERN.test(importName)) return { reason: `"${importName}" is not a valid import name` }
  // A package can ship several parsers (`parserTs` and `parserTsx`), so a parser is matched by its export too.
  if (findCalls(parsed.program, config, kind).some((entry) => entry.packageName === edit.plugin && (!isParser || entry.exportName === importName))) {
    return { source }
  }

  const options = edit.options ?? {}
  if (!isOptionValue(options)) return { reason: 'the options are not literals that can be written to a config file' }

  const key = `${kind}s`
  const array = getValue(config, key)
  if (array ? array.type !== nodeTypes.arrayExpression : !isParser) return { reason: `${key} is not an array literal` }
  // A config without `parsers` runs the defaults, so the new array lists them before the added parser.
  const defaults = isParser && !array ? DEFAULT_PARSERS.filter((parser) => parser.importName !== importName) : []

  // The missing imports by package, so `parserTs` and `parserTsx` share one line.
  const imports = getImports(parsed.program)
  const missing = memo.create<string, Array<string>>()
  for (const item of [...defaults, { importName, packageName: edit.plugin }]) {
    const from = imports.get(item.importName)?.from
    if (from && from !== item.packageName) return { reason: `${item.importName} is already imported from ${from}` }
    if (!from) memo(missing, item.packageName, () => []).push(item.importName)
  }

  // The array sits below the imports, so adding to it first leaves the import lines where they are.
  const call = `${importName}(${Object.keys(options).length ? printValue(options, quote) : ''})`
  const next =
    array?.type === nodeTypes.arrayExpression
      ? appendItem(source, array, call)
      : appendItem(source, config, `parsers: [${[...defaults.map((parser) => `${parser.importName}()`), call].join(', ')}]`)

  return {
    source: [...missing].reduceRight(
      (current, [moduleSpecifier, importNames]) => addImport({ source: current, parsed, importNames, moduleSpecifier, quote }),
      next,
    ),
  }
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

  return replaceText(source, start, end, `[\n${lines.join('\n')}\n${indent}]`)
}

// `shared-line` means splitting the plugins array onto separate lines can fix the refusal.
type DisableResult = { source: string } | { reason: string; code?: 'shared-line' }

function disablePlugin(source: string, program: Program, config: ObjectExpression, plugin: string): DisableResult {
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
function disablePluginInConfig({
  source,
  parsed,
  config,
  edit,
}: {
  source: string
  parsed: ParsedConfig
  config: ObjectExpression
  edit: DisablePluginEdit
}): EditResult {
  const result = disablePlugin(source, parsed.program, config, edit.plugin)
  if (!('reason' in result) || result.code !== 'shared-line') return result

  const split = splitPlugins(source, config)
  if (split === undefined) return result

  const reparsed = findConfigs(split)
  const reparsedConfig = 'reason' in reparsed ? undefined : findConfigEntry(reparsed.configs, edit.config)
  if ('reason' in reparsed || !reparsedConfig) return result

  return disablePlugin(split, reparsed.program, reparsedConfig, edit.plugin)
}

function enablePlugin(source: string, parsed: ParsedConfig, config: ObjectExpression, plugin: string): EditResult {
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

    const rest = replaceText(current, statement.start, statement.end)
    if (bindings.some(([local]) => new RegExp(`(?<![\\w$])${local.replaceAll('$', '\\$')}(?![\\w$])`).test(rest))) return current

    const lineStart = current.lastIndexOf('\n', statement.start - 1) + 1
    const lineEnd = current.indexOf('\n', statement.end)
    const after = lineEnd === -1 ? current.length : lineEnd + 1
    // At the top of the file, the blank line after the import goes too, so the file does not start with one.
    return replaceText(current, lineStart, lineStart === 0 && current[after] === '\n' ? after + 1 : after)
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
  const calls = findCalls(parsed.program, config, kind).filter((entry) => entry.packageName === edit.plugin)
  if (!calls[0] || array?.type !== nodeTypes.arrayExpression) return undefined
  const elements = array.elements.filter((element) => element !== null)
  if (kind === extensionKinds.parser && elements.length === calls.length) return { reason: `${edit.plugin} is the last parser in the parsers array` }
  return { source: removeItem(source, array, elements.indexOf(calls[0].call)) }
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
 * Removes every call of a plugin or parser package, and the block `disable-plugin` commented out,
 * then its unused imports. Removing what the config does not hold is a no-op. Refuses to empty
 * `parsers`, since a config with no parser cannot print files.
 */
function removeExtension(source: string, edit: RemoveExtensionEdit): EditResult {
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

// Applying edits

/** Every edit re-parses the file, since the previous one rewrote it. */
function applyEdit({ source, edit, extensions }: { source: string; edit: ConfigEdit; extensions: InstalledExtensions }): EditResult {
  const parsed = findConfigs(source)
  if ('reason' in parsed) return parsed

  const config = findConfigEntry(parsed.configs, edit.config)
  if (!config) return { reason: `no config entry found for ${JSON.stringify(edit.config)}` }
  const quote = detectQuote(parsed.program) ?? quotes.single

  switch (edit.operation) {
    case ConfigEditOperation.SET_INPUT:
      return setInput(source, config, edit.input, quote)
    case ConfigEditOperation.SET_OUTPUT:
    case ConfigEditOperation.REMOVE_OUTPUT:
      return editOutput({ source, config, edit, quote })
    case ConfigEditOperation.DISABLE_PLUGIN:
      return disablePluginInConfig({ source, parsed, config, edit })
    case ConfigEditOperation.ENABLE_PLUGIN:
      return enablePlugin(source, parsed, config, edit.plugin)
    case ConfigEditOperation.ADD_PLUGIN:
      return addPlugin({ source, parsed, config, edit, quote, extensions })
    case ConfigEditOperation.REMOVE_EXTENSION:
      return removeExtension(source, edit)
    case ConfigEditOperation.SET_OPTION:
    case ConfigEditOperation.REMOVE_OPTION:
      return editOption({ source, parsed, config, edit, quote, extensions })
  }
}

/** Applies edits in place, touching only the text each targets. A refused edit is reported and the rest still run. */
export function editConfig({ source, edits, extensions = new Map() }: { source: string; edits: Array<ConfigEdit>; extensions?: InstalledExtensions }): {
  source: string
  outcomes: Array<ConfigEditOutcome>
  changed: boolean
} {
  let current = source

  const outcomes = edits.map((edit): ConfigEditOutcome => {
    try {
      const invalid = validateEdit(edit)
      if (invalid) return { edit, applied: false, reason: invalid }

      const result = applyEdit({ source: current, edit, extensions })
      if ('reason' in result) return { edit, applied: false, reason: result.reason }
      current = result.source
      return { edit, applied: true }
    } catch (error) {
      return { edit, applied: false, reason: getErrorMessage(error) }
    }
  })

  return { source: current, outcomes, changed: current !== source }
}

/**
 * Applies `edits` to `filePath`, writing only when something changed.
 */
export async function editConfigFile({ filePath, edits, extensions }: { filePath: string; edits: Array<ConfigEdit>; extensions?: InstalledExtensions }) {
  const current = await read(filePath)
  const result = editConfig({ source: current, edits, extensions })
  if (result.changed) await writeRaw(filePath, result.source)
  return result
}
