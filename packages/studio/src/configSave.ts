import dns from 'node:dns/promises'
import { readFile, rm, writeFile } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { getErrorMessage, isPublicAddress, isRealPathInside, read, toError, writeRaw } from '@internals/utils'
import { getInputKind, type Hookable, type InputKind, type KubbHooks } from '@kubb/core'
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

type KeptEdit = (ConfigEdit & { document?: { fileName: string; text: string } }) | { reason: string }

/**
 * What `saveConfig` reads from the agent. Permissions and mode are functions, since the session can change during a save.
 */
export type ConfigSaveContext = {
  root: string
  configFile: string
  configPath: string
  hooks: Hookable<KubbHooks>
  session: Session
  permissions: () => AgentPermissions
  managed: () => boolean
  /**
   * Why a command that touches the project cannot start right now.
   */
  busy: () => AgentMessage | undefined
  /**
   * The URL and git inputs this agent saved for Studio. A generation fetches them on public addresses only.
   */
  savedInputs: Set<string>
  warn: (warning: { message: string; permission?: AgentPermission }) => Promise<void>
  logCommand: (command: 'saveConfig', info: string, requestedBy?: string) => Promise<void>
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

type SetInputEdit = Extract<ConfigEdit, { operation: typeof ConfigEditOperation.SET_INPUT }>

// A blank input goes on unchanged, so the config writer refuses it before any file is written.
function isSetInputEdit(edit: ConfigEdit): edit is SetInputEdit {
  return edit?.operation === ConfigEditOperation.SET_INPUT && typeof edit.input === 'string' && !!edit.input.trim()
}

/**
 * Whether `input` is an http(s) URL or git repository on a host that is not public. A generation trusts the host
 * of its input, so Studio must not set one that reaches the agent's own network. The name can resolve elsewhere
 * later, so a generation checks the addresses of a saved input again when it fetches it.
 */
export async function isPrivateUrlInput(input: string): Promise<boolean> {
  const target = input.replace(/^git\+/i, '')
  // The adapter reads `http:/host` as a URL too.
  if (!/^https?:/i.test(target) || !URL.canParse(target)) return false
  const host = new URL(target).hostname.replace(/^\[|\]$/g, '')
  const addresses = net.isIP(host)
    ? [host]
    : await dns.lookup(host, { all: true }).then(
        (found) => found.map(({ address }) => address),
        () => [],
      )

  return !addresses.length || addresses.some((address) => !isPublicAddress(address))
}

async function refusedInput({ input, kind, context }: { input: string; kind: InputKind; context: ConfigSaveContext }): Promise<AgentMessage | undefined> {
  const isFilePath = isFileInput(input, kind)
  if (context.managed() && (!MANAGED_INPUT_KINDS.has(kind) || isFilePath)) return AgentMessage.MANAGED_INPUT_KIND
  // The next generation reads the file itself, outside the `$ref` limit, so a symlink must not lead outside the project.
  if (isFilePath && !(await isRealPathInside({ target: path.resolve(context.root, input), base: context.root }))) {
    return AgentMessage.INPUT_OUTSIDE_PROJECT
  }
  if (await isPrivateUrlInput(input)) return AgentMessage.INPUT_PRIVATE_HOST
  return undefined
}

// One `openapi.yaml` (or `openapi.json`) per config entry.
function toDocumentEdit(edit: SetInputEdit): KeptEdit {
  const entry = edit.config === undefined || edit.config === 0 ? '' : `-${String(edit.config).replace(/[^\w.-]/g, '-')}`
  const fileName = `openapi${entry}.${isJson(edit.input) ? 'json' : 'yaml'}`
  return { ...edit, input: `./${fileName}`, document: { fileName, text: edit.input } }
}

async function keepInput({ edit, context }: { edit: ConfigEdit; context: ConfigSaveContext }): Promise<KeptEdit> {
  if (!isSetInputEdit(edit)) return edit
  if (!context.permissions().allowSaveInput) {
    await context.warn({ message: `Ignored the spec to save: ${AgentMessage.SAVE_INPUT_NOT_ALLOWED}`, permission: AgentPermission.SAVE_INPUT })
    return { reason: AgentMessage.SAVE_INPUT_NOT_ALLOWED }
  }
  const kind = getInputKind(edit.input)
  const reason = await refusedInput({ input: edit.input, kind, context })
  if (reason) return { reason }
  return kind === 'inline' ? toDocumentEdit(edit) : edit
}

// Only a URL or git input reaches the network. A file input stays inside the project.
function isRemoteInput(input: string): boolean {
  const kind = getInputKind(input)
  return (kind === 'url' || kind === 'git') && !isFileInput(input, kind)
}

/**
 * Records the URL and git inputs that reached the config file, so a generation does not trust their hosts.
 */
function rememberSavedInputs({ kept, outcomes, savedInputs }: { kept: Array<KeptEdit>; outcomes: SaveResult['outcomes']; savedInputs: Set<string> }) {
  for (const [index, edit] of kept.entries()) {
    if (!('reason' in edit) && isSetInputEdit(edit) && outcomes[index]!.applied && isRemoteInput(edit.input)) savedInputs.add(edit.input)
  }
}

function missingAsUndefined(error: NodeJS.ErrnoException): undefined {
  if (error.code !== 'ENOENT') throw error
  return undefined
}

async function putBack(file: string, original: Buffer | undefined): Promise<void> {
  await (original === undefined ? rm(file, { force: true }) : writeFile(file, original))
}

// A rollback that could not put every spec back, so the save reports the change that is still on disk.
class DocumentsLeftChanged extends Error {
  constructor(files: Array<string>, cause: unknown) {
    super(`${getErrorMessage(cause)}. Could not put back ${files.join(', ')}`, { cause })
  }
}

// A failed config write puts the specs back as they were, so every edit is reported unapplied and nothing changed.
async function restoreDocuments({ originals, root, error }: { originals: Map<string, Buffer | undefined>; root: string; error: unknown }): Promise<never> {
  const files = [...originals.keys()]
  const results = await Promise.allSettled([...originals].map(([file, original]) => putBack(file, original)))
  const left = files.filter((_file, index) => results[index]!.status === 'rejected').map((file) => path.relative(root, file))
  throw left.length ? new DocumentsLeftChanged(left, error) : error
}

// The peer can send any value, `null` included, so the input is not trusted to be an object.
function editsOf(input: SaveConfigInput | null | undefined): SaveConfigInput['edits'] | undefined {
  return Array.isArray(input?.edits) ? input.edits : undefined
}

/**
 * Writes the spec documents first, in edit order so the last edit for a file wins, and only for an edit that applies.
 * Keeps each file's first content so a failed config write can put it back.
 */
async function writeDocuments({ kept, outcomes, root }: { kept: Array<KeptEdit>; outcomes: SaveResult['outcomes']; root: string }) {
  const failed = new Map<number, string>()
  const originals = new Map<string, Buffer | undefined>()
  let wroteDocument = false
  for (const [index, edit] of kept.entries()) {
    if (!('document' in edit) || !edit.document || !outcomes[index]!.applied) continue
    const file = path.join(root, edit.document.fileName)
    try {
      const before = await readFile(file).catch(missingAsUndefined)
      // A write can fail partway, so the spec goes back to what it held before this edit.
      await writeRaw(file, edit.document.text).catch(async (error: unknown) => {
        await putBack(file, before).catch(() => undefined)
        throw error
      })
      if (!originals.has(file)) originals.set(file, before)
      wroteDocument = true
    } catch (error) {
      failed.set(index, getErrorMessage(error))
    }
  }
  return { failed, originals, wroteDocument }
}

/**
 * Applies Studio's config edits, and writes the spec documents that `set-input` edits name.
 */
export async function saveConfig({ input, context }: { input: SaveConfigInput; context: ConfigSaveContext }): Promise<SaveResult> {
  const { configPath, configFile, session } = context

  const edits = editsOf(input)
  if (!edits) {
    await context.warn({ message: 'Ignored save: the message carried no edits' })
    return { outcomes: [], changed: false }
  }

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
    for (const edit of edits) kept.push(await keepInput({ edit, context }))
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
    const { failed, originals, wroteDocument } = await writeDocuments({ kept, outcomes: written.outcomes, root: context.root })
    // An edit whose document failed is left out, so the config never points at a missing file.
    if (failed.size) written = applyEdits(failed)
    if (written.changed) await writeRaw(configFile, written.source).catch((error: unknown) => restoreDocuments({ originals, root: context.root, error }))
    const { outcomes } = written
    rememberSavedInputs({ kept, outcomes, savedInputs: context.savedInputs })
    const changed = written.changed || wroteDocument
    const applied = outcomes.filter((outcome) => outcome.applied).length
    await context.logCommand('saveConfig', `applied ${applied}/${outcomes.length} edits to ${configPath}`, input.requestedBy)

    return { outcomes, changed }
  } catch (error) {
    // Refuse every edit so Studio hears back instead of waiting.
    await emit(context.hooks, 'studio:error', { error: toError(error) })
    return { ...refuse(getErrorMessage(error)), changed: error instanceof DocumentsLeftChanged }
  } finally {
    session.saving = false
  }
}
