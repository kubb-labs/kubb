import type { KernelHandle } from 'unkernel/web'
import type { SavedExtension } from './extensions-store.ts'

/** What the sandbox runs in the guest: commands, as root, which owns the project. */
export type Guest = Pick<KernelHandle, 'exec'>

/** Where the guest mounts the Kubb disk, with the project under it. `sandbox/snapshot.js` sets it. */
const ROOT = '/opt/kubb'
/** Touched after each start and save, so the next save takes only the files changed since. On tmpfs, like the changes. */
const MARKER = '/run/kubb/saved'
/** An extension's manifest at the top of `node_modules`, with its package name. */
const EXTENSION_MANIFEST = /^project\/node_modules\/((?:@[^/]+\/)?[^/]+)\/kubb-extension\.json$/
/** A larger archive is not kept: each start reads every kept archive into memory. */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024

async function run({ guest, command }: { guest: Guest; command: string }): Promise<string> {
  const result = await guest.exec('sh', ['-c', command], { user: 'root', cwd: ROOT })
  if (result.exitCode !== 0) throw new Error(`The sandbox could not run \`${command}\`: ${result.stderr.trim()}`)

  return result.stdout
}

/** Marks now as the point the next save starts from. */
export async function markSaved(guest: Guest): Promise<void> {
  await run({ guest, command: `touch ${MARKER}` })
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** A JSON file in the guest as an object, or undefined when it is missing or holds no object. No shell reads the path. */
async function readJson({ guest, path }: { guest: Guest; path: string }): Promise<Record<string, unknown> | undefined> {
  const result = await guest.exec('cat', [path], { user: 'root', cwd: ROOT })
  if (result.exitCode !== 0) return undefined

  try {
    const value: unknown = JSON.parse(result.stdout)

    return isObject(value) ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * The project files changed since the last mark, as an archive, named after the extension the add installed: the one
 * whose manifest changed and that `project/package.json` lists, since `kubb add` saves it there. An extension it only
 * updated as a dependency does not name it. Undefined when no such extension changed, such as after a failed add, or
 * when the archive is over `MAX_ARCHIVE_BYTES`. Kubb's cache of generations stays out.
 */
export async function packChanges(guest: Guest): Promise<{ extension: SavedExtension; archive: Uint8Array<ArrayBuffer> } | undefined> {
  const listed = await run({ guest, command: `find project -type f -newer ${MARKER} ! -path 'project/node_modules/.cache/*'` })
  const files = listed.split('\n').filter(Boolean)

  const project = await readJson({ guest, path: 'project/package.json' })
  const listedNames = new Set([project?.dependencies, project?.devDependencies].flatMap((group) => Object.keys(group ?? {})))
  const packageName = files.map((file) => EXTENSION_MANIFEST.exec(file)?.[1]).find((name) => name !== undefined && listedNames.has(name))
  if (!packageName) return undefined

  const { name, version } = (await readJson({ guest, path: `project/node_modules/${packageName}/package.json` })) ?? {}
  if (typeof name !== 'string' || typeof version !== 'string') return undefined

  const packed = await guest.exec('tar', ['czf', '-', '-T', '-'], { user: 'root', cwd: ROOT, input: files.join('\n'), encoding: 'buffer' })
  if (packed.exitCode !== 0) throw new Error(`The sandbox could not pack ${name}: ${new TextDecoder().decode(packed.stderr).trim()}`)
  // Marked even when the archive is too large, so the next save does not pack these files again.
  await markSaved(guest)

  if (packed.stdout.byteLength > MAX_ARCHIVE_BYTES) return undefined

  return { extension: { name, version }, archive: new Uint8Array(packed.stdout) }
}

export type UnpackChangesOptions = {
  guest: Guest
  /** An archive from `packChanges`. */
  archive: Uint8Array
}

/** Puts an archive from `packChanges` back into the project. */
export async function unpackChanges({ guest, archive }: UnpackChangesOptions): Promise<void> {
  // `m` gives the files the current time, so the mark that follows is never older than them, whatever the guest clock says.
  const unpacked = await guest.exec('tar', ['xzmf', '-'], { user: 'root', cwd: ROOT, input: archive })
  if (unpacked.exitCode !== 0) throw new Error(`The sandbox could not unpack an extension: ${unpacked.stderr.trim()}`)
}
