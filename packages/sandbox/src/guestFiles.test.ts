import { describe, expect, it, vi } from 'vitest'
import { type Guest, MAX_ARCHIVE_BYTES, packChanges, unpackChanges } from './guestFiles.ts'

type Exec = (file: string, args: ReadonlyArray<string>, options: { input?: string | Uint8Array; encoding?: string }) => unknown

const PROJECT = { devDependencies: { '@kubb/plugin-ts': '6.0.4' } }

/**
 * A guest that answers `find` with `changed`, `cat` with the JSON in `files` by path, and `tar` with `archive`.
 */
function fakeGuest({
  changed,
  files = { 'project/package.json': PROJECT, 'project/node_modules/@kubb/plugin-ts/package.json': { name: '@kubb/plugin-ts', version: '6.0.4' } },
  archive = new Uint8Array([1, 2, 3]),
}: {
  changed: Array<string>
  files?: Record<string, unknown>
  archive?: Uint8Array
}) {
  const exec = vi.fn<Exec>(async (file, args) => {
    if (file === 'sh' && args[1]!.startsWith('find')) return { stdout: changed.join('\n'), stderr: '', exitCode: 0 }
    if (file === 'cat') {
      const path = args[0]!
      return path in files ? { stdout: JSON.stringify(files[path]), stderr: '', exitCode: 0 } : { stdout: '', stderr: 'No such file', exitCode: 1 }
    }
    if (file === 'tar') return { stdout: archive, stderr: new Uint8Array(), exitCode: 0 }
    return { stdout: '', stderr: '', exitCode: 0 }
  })
  return { guest: { exec } as unknown as Guest, exec }
}

const PLUGIN_TS = ['project/package.json', 'project/node_modules/@kubb/plugin-ts/kubb-extension.json', 'project/node_modules/@kubb/plugin-ts/package.json']

describe('packChanges', () => {
  it('packs the changed files and names the extension by its package name and version', async () => {
    const { guest, exec } = fakeGuest({ changed: PLUGIN_TS })

    const changes = await packChanges(guest)

    expect(changes?.extension).toStrictEqual({ name: '@kubb/plugin-ts', version: '6.0.4' })
    expect(changes?.archive).toStrictEqual(new Uint8Array([1, 2, 3]))
    expect(exec).toHaveBeenCalledWith('tar', ['czf', '-', '-T', '-'], expect.objectContaining({ input: PLUGIN_TS.join('\n') }))
  })

  it('reads a manifest without a shell, so a folder name from the guest is never a command', async () => {
    const { guest, exec } = fakeGuest({ changed: PLUGIN_TS })

    await packChanges(guest)

    expect(exec).toHaveBeenCalledWith('cat', ['project/node_modules/@kubb/plugin-ts/package.json'], expect.anything())
  })

  it('names the extension the project lists, not one the add only updated as a dependency', async () => {
    const changed = ['project/node_modules/@kubb/adapter-oas/kubb-extension.json', ...PLUGIN_TS]
    const { guest } = fakeGuest({ changed })

    expect((await packChanges(guest))?.extension.name).toBe('@kubb/plugin-ts')
  })

  it('packs nothing when no extension changed, such as after a failed add', async () => {
    const { guest, exec } = fakeGuest({ changed: ['project/package-lock.json'] })

    expect(await packChanges(guest)).toBeUndefined()
    expect(exec).not.toHaveBeenCalledWith('tar', expect.anything(), expect.anything())
  })

  it('ignores a manifest in a dependency of the extension', async () => {
    const { guest } = fakeGuest({ changed: ['project/node_modules/@kubb/plugin-ts/node_modules/other/kubb-extension.json'] })

    expect(await packChanges(guest)).toBeUndefined()
  })

  it('keeps no archive over the size limit, and still marks the files as saved', async () => {
    const { guest, exec } = fakeGuest({ changed: PLUGIN_TS, archive: new Uint8Array(MAX_ARCHIVE_BYTES + 1) })

    expect(await packChanges(guest)).toBeUndefined()
    expect(exec).toHaveBeenLastCalledWith('sh', ['-c', 'touch /run/kubb/saved'], expect.anything())
  })
})

describe('unpackChanges', () => {
  it('unpacks with the current time, so the next mark is never older than the files', async () => {
    const { guest, exec } = fakeGuest({ changed: [] })

    await unpackChanges({ guest, archive: new Uint8Array([1]) })

    expect(exec).toHaveBeenCalledWith('tar', ['xzmf', '-'], expect.objectContaining({ input: new Uint8Array([1]) }))
  })

  it('fails with what tar said', async () => {
    const guest = { exec: vi.fn(async () => ({ stdout: '', stderr: 'invalid magic\n', exitCode: 1 })) } as unknown as Guest

    await expect(unpackChanges({ guest, archive: new Uint8Array() })).rejects.toThrow('The sandbox could not unpack an extension: invalid magic')
  })
})
