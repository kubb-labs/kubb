import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { x } from 'tinyexec'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPackageManager, PackageManager } from './PackageManager.ts'

vi.mock('tinyexec', () => ({ x: vi.fn() }))

const pnpm = new PackageManager({ name: 'pnpm', cwd: '/repo' })

const proc = (exitCode: number, lines: Array<string>) =>
  Object.assign(
    (async function* () {
      yield* lines
    })(),
    { exitCode },
  ) as unknown as ReturnType<typeof x>

describe('PackageManager.install', () => {
  it('streams the package manager output to the caller and puts the end of it in the error when the install fails', async () => {
    const onLine = vi.fn()
    vi.mocked(x).mockReturnValueOnce(proc(0, ['Progress: resolved 3', 'Done']))
    await expect(pnpm.install({ packages: ['@kubb/plugin-zod@5.4.8'], onLine })).resolves.toBeUndefined()
    expect(x).toHaveBeenCalledWith('pnpm', ['add', '-D', '@kubb/plugin-zod@5.4.8'], {
      nodeOptions: { cwd: '/repo', stdio: ['ignore', 'pipe', 'pipe'] },
      timeout: 5 * 60_000,
      throwOnError: false,
    })
    expect(onLine.mock.calls.flat()).toStrictEqual(['Progress: resolved 3', 'Done'])

    vi.mocked(x).mockReturnValueOnce(proc(1, ['Progress: resolved 3', 'ERR_PNPM_FETCH_404 Not Found']))
    await expect(pnpm.install({ packages: ['@kubb/plugin-nope'] })).rejects.toThrow(
      /failed with exit code 1:\nProgress: resolved 3\nERR_PNPM_FETCH_404 Not Found$/,
    )
  })

  it.each([
    { packageManager: pnpm, args: ['add', '--save-prod', 'zod@^4.0.0'] },
    { packageManager: new PackageManager({ name: 'npm', cwd: '/repo' }), args: ['i', '--save-prod', 'zod@^4.0.0'] },
    { packageManager: new PackageManager({ name: 'yarn', cwd: '/repo' }), args: ['add', 'zod@^4.0.0'] },
  ])('adds the packages to dependencies in prod mode with $packageManager.name, whatever .npmrc says', async ({ packageManager, args }) => {
    vi.mocked(x).mockReturnValueOnce(proc(0, []))
    await packageManager.install({ packages: ['zod@^4.0.0'], mode: 'prod' })

    expect(x).toHaveBeenLastCalledWith(packageManager.agent, args, expect.objectContaining({ nodeOptions: expect.objectContaining({ cwd: '/repo' }) }))
  })
})

describe('PackageManager.installGlobal', () => {
  it.each([
    { name: 'npm', command: 'npm', args: ['i', '-g', 'kubb@latest'] },
    { name: 'pnpm', command: 'pnpm', args: ['add', '-g', 'kubb@latest'] },
    { name: 'yarn', command: 'yarn', args: ['global', 'add', 'kubb@latest'] },
    { name: 'bun', command: 'bun', args: ['add', '-g', 'kubb@latest'] },
  ] as const)('installs globally with $name', async ({ name, command, args }) => {
    vi.mocked(x).mockReturnValueOnce(proc(0, []))
    await new PackageManager({ name, cwd: '/repo' }).installGlobal({ packages: ['kubb@latest'] })

    expect(x).toHaveBeenLastCalledWith(command, args, expect.anything())
  })
})

describe('PackageManager.uninstall', () => {
  it('removes the packages with the package manager', async () => {
    vi.mocked(x).mockReturnValueOnce(proc(0, []))
    await pnpm.uninstall({ packages: ['@kubb/plugin-zod'] })

    expect(x).toHaveBeenLastCalledWith(
      'pnpm',
      ['remove', '@kubb/plugin-zod'],
      expect.objectContaining({ nodeOptions: expect.objectContaining({ cwd: '/repo' }) }),
    )
  })
})

describe('PackageManager.command', () => {
  it('prints the command a person would type', () => {
    expect(pnpm.command('run', ['generate', '--watch'])).toBe('pnpm run generate --watch')
    expect(pnpm.command('global', ['kubb@latest'])).toBe('pnpm add -g kubb@latest')
  })
})

describe('workspace roots', () => {
  let cwd: string

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'kubb-pm-'))
  })

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true })
  })

  it('adds -w at a pnpm workspace root', async () => {
    writeFileSync(join(cwd, 'pnpm-workspace.yaml'), 'packages: [packages/*]')
    const packageManager = new PackageManager({ name: 'pnpm', cwd })

    expect(await packageManager.installCommand({ packages: ['kubb@latest'], workspaceRoot: true })).toBe('pnpm add -D -w kubb@latest')
    expect(await packageManager.installCommand({ packages: ['kubb@latest'] })).toBe('pnpm add -D kubb@latest')

    vi.mocked(x).mockReturnValueOnce(proc(0, []))
    await packageManager.install({ packages: ['kubb@latest'], workspaceRoot: true })
    expect(x).toHaveBeenLastCalledWith('pnpm', ['add', '-D', '-w', 'kubb@latest'], expect.anything())
  })

  it('adds nothing in a pnpm project that is not a workspace', async () => {
    expect(await new PackageManager({ name: 'pnpm', cwd }).workspaceRootFlag()).toBeUndefined()
  })

  it('adds -W at a Yarn 1 workspace root and nothing for Yarn 2 and later', async () => {
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }))

    expect(await new PackageManager({ name: 'yarn', agent: 'yarn', cwd }).workspaceRootFlag()).toBe('-W')
    expect(await new PackageManager({ name: 'yarn', agent: 'yarn@berry', cwd }).workspaceRootFlag()).toBeUndefined()
  })

  it('adds nothing for npm and bun', async () => {
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }))

    expect(await new PackageManager({ name: 'npm', cwd }).workspaceRootFlag()).toBeUndefined()
    expect(await new PackageManager({ name: 'bun', cwd }).workspaceRootFlag()).toBeUndefined()
  })
})

describe('createPackageManager', () => {
  let cwd: string

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'kubb-pm-'))
  })

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true })
  })

  it('prefers the packageManager field over lock files', async () => {
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({ packageManager: 'yarn@4.0.0' }))
    writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')

    expect(await createPackageManager({ cwd })).toMatchObject({ name: 'yarn', agent: 'yarn@berry', cwd })
  })

  it('detects bun from its lock file', async () => {
    writeFileSync(join(cwd, 'bun.lockb'), '')

    expect((await createPackageManager({ cwd })).name).toBe('bun')
  })

  it('ignores a lock file in a parent folder, unless searchParents is set', async () => {
    writeFileSync(join(cwd, 'pnpm-lock.yaml'), '')
    const project = join(cwd, 'app')
    mkdirSync(project)

    expect((await createPackageManager({ cwd: project })).name).toBe('npm')
    expect(await createPackageManager({ cwd: project, searchParents: true })).toMatchObject({ name: 'pnpm', cwd: project })
  })
})
