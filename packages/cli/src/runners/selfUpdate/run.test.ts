import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
  process.exitCode = undefined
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
    ['/home/me/code/dlx/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/project/node_modules/.pnpm/kubb@5.14.2/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/project/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/work/pnpm/global/app/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/work/yarn/global/app/node_modules/kubb/bin/kubb.js', { kind: 'local' }],
    ['/home/me/.local/share/pnpm/global/v11/node_modules/kubb/bin/kubb.js', { kind: 'global', packageManager: 'pnpm' }],
    ['C:\\Users\\me\\AppData\\Roaming\\nvm\\v22\\node_modules\\kubb\\bin\\kubb.js', { kind: 'local' }],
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
  })

  it.each([
    ['/home/me/.npm/_npx/1a2b3c/node_modules/kubb/bin/kubb.js', 'npx kubb@latest'],
    ['/home/me/.volta/tools/image/packages/kubb/lib/node_modules/kubb/bin/kubb.js', 'volta install kubb@latest'],
  ])('prints what to run for %s', async (binPath, command) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()

    await run({ dryRun: false, binPath })

    expect(install).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain(command)
  })

  it('updates the package that owns the bin file', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    const packageDir = path.join(cwd, 'lib/node_modules/@kubb/cli')
    await mkdir(path.join(packageDir, 'bin'), { recursive: true })
    await writeFile(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@kubb/cli' }))

    await run({ dryRun: false, binPath: path.join(packageDir, 'bin/kubb.js') })

    expect(install).toHaveBeenCalledWith(expect.objectContaining({ packages: ['@kubb/cli@latest'] }))
  })

  it('treats a project in a folder named lib as a project, not an npm global install', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const global = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()
    const local = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    const project = path.join(cwd, 'lib')
    await mkdir(project)
    await writeFile(path.join(project, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }))

    await run({ dryRun: false, binPath: path.join(project, 'node_modules/kubb/bin/kubb.js'), cwd: project })

    expect(global).not.toHaveBeenCalled()
    expect(local).toHaveBeenCalledWith(expect.objectContaining({ cwd: project }))
  })

  it('uses the lock file at the monorepo root and adds -w at a pnpm workspace root', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    const app = path.join(cwd, 'packages/api')
    await mkdir(app, { recursive: true })
    await writeFile(path.join(cwd, 'pnpm-lock.yaml'), '')
    await writeFile(path.join(cwd, 'pnpm-workspace.yaml'), 'packages: [packages/*]')
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }))
    await writeFile(path.join(app, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }))

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd: app })
    expect(install).toHaveBeenLastCalledWith(
      expect.objectContaining({ cwd: app, packages: ['kubb@latest'], packageManager: expect.objectContaining({ name: 'pnpm' }) }),
    )

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })
    expect(install).toHaveBeenLastCalledWith(expect.objectContaining({ cwd, packages: ['-w', 'kubb@latest'] }))
  })

  it('fails when no package.json lists kubb for a project install', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const global = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { other: '^1.0.0' } }))

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })

    expect(global).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })

  it('treats a node_modules with no package.json above it as a global npm install', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installGlobalPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))

    // Like nvm-windows or a custom npm prefix: `<prefix>/node_modules/kubb`, with no `lib` or `npm` folder.
    await run({ dryRun: false, binPath: path.join(cwd, 'nvm/v22/node_modules/kubb/bin/kubb.js'), cwd })

    expect(install).toHaveBeenCalledWith(expect.objectContaining({ packages: ['kubb@latest'], packageManager: { name: 'npm', agent: 'npm' } }))
  })

  it('adds -W at a Yarn 1 workspace root', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    await writeFile(path.join(cwd, 'yarn.lock'), '')
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ workspaces: ['packages/*'], devDependencies: { kubb: '^5.0.0' } }))

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })

    expect(install).toHaveBeenCalledWith(
      expect.objectContaining({ packages: ['-W', 'kubb@latest'], packageManager: expect.objectContaining({ name: 'yarn' }) }),
    )
  })

  it('keeps kubb in dependencies when the project lists it there', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ dependencies: { kubb: '^5.0.0' } }))

    await run({ dryRun: false, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })

    expect(install).toHaveBeenCalledWith(expect.objectContaining({ mode: 'prod' }))
  })

  it('prints the project install command on a dry run', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('999.0.0')
    const install = vi.spyOn(utils, 'installPackages').mockResolvedValue()
    cwd = await mkdtemp(path.join(tmpdir(), 'kubb-self-update-'))
    await writeFile(path.join(cwd, 'pnpm-lock.yaml'), '')
    await writeFile(path.join(cwd, 'pnpm-workspace.yaml'), 'packages: [packages/*]')
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ devDependencies: { kubb: '^5.0.0' } }))

    await run({ dryRun: true, binPath: path.join(cwd, 'node_modules/kubb/bin/kubb.js'), cwd })

    expect(install).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain('pnpm add -D -w kubb@latest')
  })
})
