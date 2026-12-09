import { describe, expect, it, vi } from 'vitest'
import { type Guest, packChanges, unpackChanges } from './guestFiles.ts'

type Exec = (file: string, args: ReadonlyArray<string>, options: { input?: string | Uint8Array; encoding?: string }) => unknown

/** A guest that answers `find` with `changed`, `cat` with the package's manifest, and `tar` with `archive`. */
function fakeGuest({ changed, manifest = { name: '@kubb/plugin-ts', version: '6.0.4' } }: { changed: Array<string>; manifest?: object }) {
  const exec = vi.fn<Exec>(async (file, args) => {
    const command = file === 'sh' ? args[1]! : file
    if (command.startsWith('find')) return { stdout: changed.join('\n'), stderr: '', exitCode: 0 }
    if (command.startsWith('cat')) return { stdout: JSON.stringify(manifest), stderr: '', exitCode: 0 }
    if (command === 'tar') return { stdout: new Uint8Array([1, 2, 3]), stderr: new Uint8Array(), exitCode: 0 }
    return { stdout: '', stderr: '', exitCode: 0 }
  })
  return { guest: { exec } as unknown as Guest, exec }
}

describe('packChanges', () => {
  it('packs the changed files and names the extension by its package name and version', async () => {
    const changed = ['project/package.json', 'project/node_modules/@kubb/plugin-ts/kubb-extension.json', 'project/node_modules/@kubb/plugin-ts/package.json']
    const { guest, exec } = fakeGuest({ changed })

    const changes = await packChanges(guest)

    expect(changes?.extension).toEqual({ name: '@kubb/plugin-ts', version: '6.0.4' })
    expect(changes?.archive).toEqual(new Uint8Array([1, 2, 3]))
    expect(exec).toHaveBeenCalledWith('tar', ['czf', '-', '-T', '-'], expect.objectContaining({ input: changed.join('\n') }))
    expect(exec).toHaveBeenCalledWith('sh', ['-c', "cat 'project/node_modules/@kubb/plugin-ts/package.json'"], expect.anything())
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
})

describe('unpackChanges', () => {
  it('fails with what tar said', async () => {
    const guest = { exec: vi.fn(async () => ({ stdout: '', stderr: 'invalid magic\n', exitCode: 1 })) } as unknown as Guest

    await expect(unpackChanges(guest, new Uint8Array())).rejects.toThrow('The sandbox could not unpack an extension: invalid magic')
  })
})
