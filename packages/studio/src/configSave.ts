import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getErrorMessage, isRealPathInside, read, toError, writeAtomic } from '@internals/utils'
import { getInputKind, type Hookable, type KubbHooks } from '@kubb/core'
import { editConfig } from '@internals/shared'
import { readInstalledExtensions } from './extensions.ts'
import { isFileInput, MANAGED_INPUT_KINDS } from './generationRun.ts'
import {
  AgentMessage,
  AgentPermission,
  type AgentPermissions,
  type ConfigEdit,
  ConfigEditOperation,
  type SaveConfigInput,
  type SaveResult,
} from './protocol.ts'
import { emit, type Session } from './session.ts'

/** A save's edit once a `set-input` document is named, or why it was refused. */
type KeptEdit = (ConfigEdit & { document?: { fileName: string; text: string } }) | { reason: string }

/** What `saveConfig` reads from the agent. Permissions and mode are read each time, as the session can change during a save. */
export type ConfigSaveContext = {
  root: string
  configFile: string
  configPath: string
  hooks: Hookable<KubbHooks>
  session: Session
  permissions: () => AgentPermissions
  managed: () => boolean
  /**
   * Why a command that touches the project cannot start right now, as an {@link AgentMessage}.
   */
  busy: () => AgentMessage | undefined
  warn: (warning: { message: string; permission?: AgentPermission }) => Promise<void>
  logCommand: (command: 'saveConfig', info: string, requestedBy?: string) => Promise<void>
}

/** Whether `text` parses as JSON, so a pasted document is saved under the matching extension. */
function isJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

/**
 * Readies a `set-input` edit for the config file: a document is pointed at `openapi.yaml` (`openapi.json`
 * for JSON) in the project, one file per config entry, for `saveConfig` to write once the edit applies.
 * A managed agent refuses a file path, as in a generation. Every agent refuses a file path outside the project.
 */
async function keepInput(edit: ConfigEdit, context: ConfigSaveContext): Promise<KeptEdit> {
  // A blank input goes on unchanged, so the config writer refuses it before any file is written.
  if (edit?.operation !== ConfigEditOperation.SET_INPUT || typeof edit.input !== 'string' || !edit.input.trim()) return edit
  if (!context.permissions().allowSaveInput) {
    await context.warn({ message: `Ignored the spec to save: ${AgentMessage.SAVE_INPUT_NOT_ALLOWED}`, permission: AgentPermission.SAVE_INPUT })
    return { reason: AgentMessage.SAVE_INPUT_NOT_ALLOWED }
  }
  const kind = getInputKind(edit.input)
  const isFilePath = isFileInput(edit.input, kind)
  if (context.managed() && (!MANAGED_INPUT_KINDS.has(kind) || isFilePath)) return { reason: AgentMessage.MANAGED_INPUT_KIND }
  // The next generation reads the input file itself, and the `$ref` limit does not cover it. Studio sends the
  // path, so a symlink inside the project must not lead outside it.
  if (isFilePath && !(await isRealPathInside({ target: path.resolve(context.root, edit.input), base: context.root }))) {
    return { reason: AgentMessage.INPUT_OUTSIDE_PROJECT }
  }
  if (kind !== 'inline') return edit

  const entry = edit.config === undefined || edit.config === 0 ? '' : `-${String(edit.config).replace(/[^\w.-]/g, '-')}`
  const fileName = `openapi${entry}.${isJson(edit.input) ? 'json' : 'yaml'}`
  return { ...edit, input: `./${fileName}`, document: { fileName, text: edit.input } }
}

/**
 * Applies Studio's config edits to the config file, and writes the spec documents that `set-input` edits name.
 */
export async function saveConfig(input: SaveConfigInput, context: ConfigSaveContext): Promise<SaveResult> {
  const { configPath, configFile, session } = context

  // The peer can send any value, `null` included, so the input is not trusted to be an object.
  if (!Array.isArray(input?.edits)) {
    await context.warn({ message: 'Ignored save: the message carried no edits' })
    return { outcomes: [], changed: false }
  }

  const edits = input.edits
  const refuse = (reason: string): SaveResult => ({ outcomes: edits.map((edit) => ({ edit, applied: false, reason })), changed: false })

  if (!context.permissions().allowConfigEdit) {
    await context.warn({ message: `Ignored save: ${AgentMessage.CONFIG_EDIT_NOT_ALLOWED}`, permission: AgentPermission.CONFIG_EDIT })
    return refuse(AgentMessage.CONFIG_EDIT_NOT_ALLOWED)
  }

  // A running generation reloads the config, so it would see half the change.
  const busy = context.busy()
  if (busy) return refuse(busy)

  // Keeps `kubb add` from rewriting the config while this save is still writing it.
  session.saving = true
  try {
    const kept: Array<KeptEdit> = []
    for (const edit of edits) kept.push(await keepInput(edit, context))
    const configSource = read(configFile)
    const [source, extensions] = await Promise.all([configSource, readInstalledExtensions({ root: context.root, source: configSource })])
    const applyEdits = (failed: Map<number, string>) => {
      const result = editConfig({ source, edits: kept.flatMap((item, index) => ('reason' in item || failed.has(index) ? [] : [item])), extensions })
      let next = 0
      // Back in the order Studio sent them, each naming the edit as sent rather than the document's file.
      const outcomes = kept.map((item, index): SaveResult['outcomes'][number] => {
        const reason = 'reason' in item ? item.reason : failed.get(index)
        return reason !== undefined ? { edit: edits[index]!, applied: false, reason } : { ...result.outcomes[next++]!, edit: edits[index]! }
      })
      return { ...result, outcomes }
    }
    let written = applyEdits(new Map())
    // Documents go first, in edit order so the last edit for a file wins, and only for an edit that applies.
    const failed = new Map<number, string>()
    let wroteDocument = false
    for (const [index, edit] of kept.entries()) {
      if (!('document' in edit) || !edit.document || !written.outcomes[index]!.applied) continue
      try {
        await writeFile(path.join(context.root, edit.document.fileName), edit.document.text, 'utf-8')
        wroteDocument = true
      } catch (error) {
        failed.set(index, getErrorMessage(error))
      }
    }
    // An edit whose document failed is left out, so the config never points at a missing file.
    if (failed.size) written = applyEdits(failed)
    // Atomic, so an interrupted save never leaves a truncated config.
    if (written.changed) await writeAtomic(configFile, written.source)
    const { outcomes } = written
    const changed = written.changed || wroteDocument
    const applied = outcomes.filter((outcome) => outcome.applied).length
    await context.logCommand('saveConfig', `applied ${applied}/${outcomes.length} edits to ${configPath}`, input.requestedBy)

    return { outcomes, changed }
  } catch (error) {
    // Refuse every edit so Studio hears back instead of waiting.
    await emit(context.hooks, 'studio:error', { error: toError(error) })
    return refuse(getErrorMessage(error))
  } finally {
    session.saving = false
  }
}
