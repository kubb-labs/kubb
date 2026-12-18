import { afterEach, describe, expect, it, vi } from 'vitest'
import { withCommandRun } from '../ui/commandRun.ts'
import { createInstaller } from './Installer.ts'
import type { PackageManager } from './PackageManager.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

function fakePackageManager(install: PackageManager['install']): PackageManager {
  return { name: 'pnpm', install } as unknown as PackageManager
}

describe('Installer.install', () => {
  it('sends the install as one action with each line the package manager writes', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const installer = createInstaller({
      packageManager: fakePackageManager(async ({ onLine }) => onLine?.('\u001B[32mDone\u001B[39m')),
      plain: true,
    })

    const run = await withCommandRun({ command: 'add' }, async (current) => {
      await installer.install({ packages: ['@kubb/plugin-zod'], names: '@kubb/plugin-zod' })

      return current
    })

    const [start, output, end] = run.events.slice(1).map(({ type, data }) => [type, data] as const)
    const id = (start?.[1] as { id: string }).id
    expect([start, output, end]).toStrictEqual([
      ['kubb:action:start', { id, kind: 'install', name: '@kubb/plugin-zod', command: 'pnpm' }],
      ['kubb:action:output', { id, line: 'Done' }],
      ['kubb:action:end', { id, kind: 'install', name: '@kubb/plugin-zod', command: 'pnpm', success: true }],
    ])
  })

  it('ends a failed install with its error and rethrows it', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const installer = createInstaller({
      packageManager: fakePackageManager(async () => {
        throw new Error('\u001B[31mERR_PNPM_FETCH_404\u001B[39m')
      }),
      plain: true,
    })

    const run = await withCommandRun({ command: 'add' }, async (current) => {
      await expect(installer.install({ packages: ['@kubb/nope'], names: '@kubb/nope' })).rejects.toThrow('ERR_PNPM_FETCH_404')

      return current
    })

    expect(run.events.at(-1)).toMatchObject({ type: 'kubb:action:end', data: { success: false, error: { message: 'ERR_PNPM_FETCH_404' } } })
  })
})
