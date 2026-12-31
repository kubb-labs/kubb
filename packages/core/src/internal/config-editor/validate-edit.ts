import { findEscapingOutputPath, isOutputKey, isSafeKey } from './edit-rules.ts'
import { type ConfigEdit, ConfigEditOperation, extensionKinds } from './config-edit.ts'

const OPERATIONS = new Set<string>(Object.values(ConfigEditOperation))
const OPTION_OPERATIONS = new Set<string>([ConfigEditOperation.SET_OPTION, ConfigEditOperation.REMOVE_OPTION])
const OUTPUT_OPERATIONS = new Set<string>([ConfigEditOperation.SET_OUTPUT, ConfigEditOperation.REMOVE_OUTPUT])
const KINDS = new Set<string>(Object.values(extensionKinds))

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function validateKind({ operation, kind, isOption }: { operation: string; kind: unknown; isOption: boolean }): string | undefined {
  if (kind === undefined) return undefined
  if (typeof kind !== 'string' || !KINDS.has(kind)) return `unknown kind ${JSON.stringify(kind)}`
  const takesKind = operation === ConfigEditOperation.ADD_PLUGIN || operation === ConfigEditOperation.REMOVE_EXTENSION
  if (takesKind && kind === extensionKinds.adapter) return `${operation} takes a plugin, since a config has one adapter`
  if (!isOption && !takesKind) return `${operation} edits the plugins array, so it takes no kind`

  return undefined
}

function validatePath({ path, isOutput }: { path: unknown; isOutput: boolean }): string | undefined {
  if (!Array.isArray(path) || !path.every(isNonEmptyString)) return 'path must be a list of option names'
  const [head] = path
  if (head === undefined) return 'no option path given'

  const unsafe = path.find((key) => !isSafeKey(key))
  if (unsafe !== undefined) return `${unsafe} cannot be used as an option name`

  if (isOutput && !isOutputKey(head)) return `output.${head} can only be changed in the config file`

  return undefined
}

/** The checks for every edit but `set-input`: its plugin, the paths it writes, its kind, and its option path. */
function validateExtensionEdit(operation: string, { plugin, path, kind, value, options }: Record<string, unknown>): string | undefined {
  const isOption = OPTION_OPERATIONS.has(operation)
  const isOutput = OUTPUT_OPERATIONS.has(operation)

  if (!isOutput && !isNonEmptyString(plugin)) return 'the edit names no plugin'

  // The next generation writes there, so an edit may only point a plugin inside the output folder.
  const written =
    operation === ConfigEditOperation.SET_OPTION && Array.isArray(path) ? path.reduceRight<unknown>((inner, key) => ({ [String(key)]: inner }), value) : options
  const escaping = findEscapingOutputPath(written)
  if (escaping !== undefined) return `output.path ${JSON.stringify(escaping)} resolves outside the output folder`

  const invalidKind = validateKind({ operation, kind, isOption })
  if (invalidKind !== undefined) return invalidKind

  if (!isOption && !isOutput) return undefined

  return validatePath({ path, isOutput })
}

/** Edits cross the wire, so their shape is checked before anything reads them. */
export function validateEdit(edit: ConfigEdit): string | undefined {
  const fields = (typeof edit === 'object' && edit !== null ? edit : {}) as Record<string, unknown>
  const { operation, config, input } = fields

  if (typeof operation !== 'string' || !OPERATIONS.has(operation)) return `unknown operation ${JSON.stringify(operation)}`
  if (config !== undefined && typeof config !== 'string' && !Number.isSafeInteger(config)) return 'config must name an entry or give its index'

  if (operation === ConfigEditOperation.SET_INPUT) {
    return typeof input === 'string' && input.trim() !== '' ? undefined : 'the edit names no input'
  }

  return validateExtensionEdit(operation, fields)
}
