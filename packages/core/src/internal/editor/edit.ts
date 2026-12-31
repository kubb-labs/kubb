import type { ObjectExpression } from '../../typescript/parser.ts'
import { getErrorMessage, read, writeRaw } from '@internals/utils'
import { nodeTypes } from './source-nodes.ts'
import { isOptionValue, isOutputValue } from './rules.ts'
import { appendItem, printValue, quotes, type Quote, replaceText, wrapPath } from './text.ts'
import { type ConfigEdit, ConfigEditOperation, type ConfigEditOutcome, type InstalledExtensions } from './config-edit.ts'
import { detectQuote, findConfigEntry, findConfigs, findProperty, getOutput, isOverridden, isPlainProperty } from './find.ts'
import { editOption } from './edit-option.ts'
import { addPlugin, disablePluginInConfig, enablePlugin, removeExtension } from './edit-plugin.ts'
import type { EditResult } from './edit-result.ts'
import { removeAtPath, setAtPath } from './option-path.ts'
import { validateEdit } from './validate-edit.ts'

export { DEFAULT_ADAPTER } from './edit-option.ts'

type OutputEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_OUTPUT | typeof ConfigEditOperation.REMOVE_OUTPUT }>

// Editing the config's own fields

function setInput({ source, config, input, quote }: { source: string; config: ObjectExpression; input: string; quote: Quote }): EditResult {
  const value = printValue(input, quote)
  const found = findProperty(config, 'input')
  if (!found) return { source: appendItem(source, config, `input: ${value}`) }
  if (found.member.type !== nodeTypes.property || !isPlainProperty(found.member)) return { reason: 'input is not a plain property' }
  if (isOverridden(config, found.index)) return { reason: 'a spread after input could override it' }
  return { source: replaceText(source, found.member.value, value) }
}

function editOutput({ source, config, edit, quote }: { source: string; config: ObjectExpression; edit: OutputEdit; quote: Quote }): EditResult {
  const output = getOutput(config)
  if ('reason' in output) return output
  if (edit.operation === ConfigEditOperation.REMOVE_OUTPUT) return removeAtPath({ source, options: output.object, path: edit.path })

  const [key, ...rest] = edit.path
  if (key === undefined || !isOptionValue(edit.value) || !isOutputValue({ key, value: wrapPath(rest, edit.value) })) {
    return { reason: `the value is not one output.${key} takes` }
  }
  return setAtPath({ source, options: output.object, path: edit.path, value: edit.value, quote })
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
      return setInput({ source, config, input: edit.input, quote })
    case ConfigEditOperation.SET_OUTPUT:
    case ConfigEditOperation.REMOVE_OUTPUT:
      return editOutput({ source, config, edit, quote })
    case ConfigEditOperation.DISABLE_PLUGIN:
      return disablePluginInConfig({ source, parsed, config, edit })
    case ConfigEditOperation.ENABLE_PLUGIN:
      return enablePlugin({ source, parsed, config, edit })
    case ConfigEditOperation.ADD_PLUGIN:
      return addPlugin({ source, parsed, config, edit, quote, extensions })
    case ConfigEditOperation.REMOVE_EXTENSION:
      return removeExtension(source, edit)
    case ConfigEditOperation.SET_OPTION:
    case ConfigEditOperation.REMOVE_OPTION:
      break
  }

  return editOption({ source, parsed, config, edit, quote, extensions })
}

/** Applies edits in place, touching only the text each targets. A refused edit is reported and the rest still run. */
export function editConfig({
  source,
  edits,
  extensions = new Map(),
}: {
  source: string
  edits: Array<ConfigEdit>
  extensions?: InstalledExtensions | undefined
}): {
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
export async function editConfigFile({
  filePath,
  edits,
  extensions,
}: {
  filePath: string
  edits: Array<ConfigEdit>
  extensions?: InstalledExtensions | undefined
}): Promise<ReturnType<typeof editConfig>> {
  const current = await read(filePath)
  const result = editConfig({ source: current, edits, extensions })
  if (result.changed) await writeRaw(filePath, result.source)
  return result
}
