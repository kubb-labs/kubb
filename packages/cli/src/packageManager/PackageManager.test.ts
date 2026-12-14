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
