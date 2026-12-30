import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInstaller } from './installer.ts'
import type { PackageManager } from './packageManager.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

function fakePackageManager(install: PackageManager['install']): PackageManager {
  return { name: 'pnpm', install } as unknown as PackageManager
}

describe('Installer.install', () => {
  it('prints one line for a plain install that succeeded', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const installer = createInstaller({
      packageManager: fakePackageManager(async ({ onLine }) => onLine?.('Done')),
      plain: true,
    })

    await installer.install({ packages: ['@kubb/plugin-zod'], names: '@kubb/plugin-zod' })

    expect(log.mock.calls.flat()).toStrictEqual([expect.stringContaining('Installed @kubb/plugin-zod with pnpm')])
  })

  it('rethrows the error of a failed install', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const installer = createInstaller({
      packageManager: fakePackageManager(async () => {
        throw new Error('\u001B[31mERR_PNPM_FETCH_404\u001B[39m')
      }),
      plain: true,
    })

    await expect(installer.install({ packages: ['@kubb/nope'], names: '@kubb/nope' })).rejects.toThrow('ERR_PNPM_FETCH_404')
  })
})
