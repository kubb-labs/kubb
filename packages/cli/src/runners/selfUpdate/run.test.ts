import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { version } from '../../../package.json'
import * as updateCheck from '../../utils/updateCheck.ts'
import * as utils from '../init/utils.ts'
import { detectInstallation, run } from './run.ts'

let cwd: string | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  if (cwd) await rm(cwd, { recursive: true, force: true })
  cwd = undefined
})

describe('detectInstallation', () => {
  it.each([
    ['/usr/local/lib/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['/home/me/.nvm/versions/node/v24.19.0/lib/node_modules/@kubb/cli/bin/kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\kubb\\bin\\kubb.js', { kind: 'global', packageManager: 'npm' }],
    ['/home/me/.local/share/pnpm/global/5/.pnpm/kubb@5.14.2/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['/Users/me/Library/pnpm/global/5/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['/home/me/.config/yarn/global/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'yarn' }],
    ['C:\\Users\\me\\AppData\\Local\\Yarn\\Data\\global\\node_modules\\kubb\\bin\\kubb.js', { kind: 'global', packageManager: 'yarn' }],
    ['/home/me/.bun/install/global/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'bun' }],
    ['/home/me/.volta/tools/image/packages/kubb/lib/node_modules/kubb/bin/kubb.js', { kind: 'volta' }],
    ['/home/me/.npm/_npx/1a2b3c/node_modules/kubb/bin/kubb.js', { kind: 'temporary' }],
    ['/home/me/.cache/pnpm/dlx/abc/node_modules/kubb/bin/kubb.js', { kind: 'temporary' }],
    ['/home/me/project/node_modules/.pnpm/kubb@5.14.2/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/project/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
  ])('reads %s', (binPath, expected) => {
    expect(detectInstallation(binPath)).toStrictEqual(expected)
  })
})

describe('kubb self-update', () => {
  it('runs the global install of the package manager that installed kubb', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()

    await run({ dryRun: false, binPath: '/home/me/.local/share/pnpm/global/5/node_modules/kubb/bin/kubb.js' })

    expect(install).toHaveBeenCalledWith(expect.objectContaining({ packages: ['kubb@latest'], packageManager: { name: 'pnpm', agent: 'pnpm' } }))
  })

  it('installs nothing on a dry run', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()

    await run({ dryRun: true, binPath: '/usr/local/lib/node_modules/kubb/bin/kubb.js' })

    expect(install).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain('npm i -g kubb@latest')
  })

  it('installs nothing when kubb is up to date', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue(version)
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()

    await run({ dryRun: false, binPath: '/usr/local/lib/node_modules/kubb/bin/kubb.js' })

    expect(install).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain(`Kubb v${version} is up to date`)
  })

  it('updates the project dependency with the project package manager', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }))
    await writeFile(path.join(cwd, 'pnpm-lock.yaml'), '')

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })

    expect(install).toHaveBeenCalledWith(
      expect.objectContaining({ packages: ['kubb@latest'], cwd, mode: 'dev', packageManager: expect.objectContaining({ name: 'pnpm' }) }),
    )
  })

  it('fails when npm cannot be reached', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue(undefined)

    await run({ dryRun: false, binPath: '/usr/local/lib/node_modules/kubb/bin/kubb.js' })

    expect(process.exitCode).toBe(1)
    process.exitCode = 0
  })
})
