import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { x } from 'tinyexec'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBuild } from './loadBuild.ts'

vi.mock('tinyexec', () => ({ x: vi.fn() }))

let dir: string

/** Writes a fake `@kubb/build` under `root` whose `createBuild().publish()` answers `label`. */
async function installFake({ root, label }: { root: string; label: string }): Promise<void> {
  const packageDir = path.join(root, 'node_modules', '@kubb', 'build')
  await mkdir(path.join(packageDir, 'dist'), { recursive: true })
  await writeFile(
    path.join(packageDir, 'package.json'),
    JSON.stringify({ name: '@kubb/build', type: 'module', exports: { '.': { import: { default: './dist/index.js' } }, './package.json': './package.json' } }),
  )
  await writeFile(path.join(packageDir, 'dist', 'index.js'), `export const createBuild = () => ({ publish: async () => ${JSON.stringify(label)} })\n`)
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kubb-load-build-'))
  await Promise.all(['project', 'cli', 'cache'].map((name) => mkdir(path.join(dir, name))))
})

afterEach(async () => {
  vi.mocked(x).mockReset()
  await rm(dir, { recursive: true, force: true })
})

type NpmOptions = {
  exitCode?: number
  stderr?: string
  /** Runs before npm writes its package, such as another run that installs first. */
  before?: () => Promise<unknown>
}

/** Makes the mocked npm write a fake `@kubb/build` into its `cwd`, then exit with `exitCode`. */
function mockNpm({ exitCode = 0, stderr = '', before }: NpmOptions = {}): void {
  const run = async (_command: string, _args?: Array<string>, options?: { nodeOptions?: { cwd?: unknown } }) => {
    await before?.()
    if (exitCode === 0) await installFake({ root: String(options?.nodeOptions?.cwd), label: 'fetched' })

    return { exitCode, stdout: '', stderr }
  }

  vi.mocked(x).mockImplementationOnce(run as unknown as typeof x)
}

describe('loadBuild', () => {
  const options = () => ({ roots: [path.join(dir, 'project')], cliRoot: path.join(dir, 'cli'), cacheDir: path.join(dir, 'cache'), version: '5.40.0' })

  it('uses the @kubb/build the project installs, without fetching', async () => {
    await installFake({ root: path.join(dir, 'project'), label: 'project' })
    await installFake({ root: path.join(dir, 'cli'), label: 'cli' })
    const install = vi.fn()

    const { createBuild } = await loadBuild({ ...options(), install })

    await expect(createBuild({} as never).publish()).resolves.toBe('project')
    expect(install).not.toHaveBeenCalled()
  })

  it('uses the @kubb/build next to the CLI when the project has none, without fetching', async () => {
    await installFake({ root: path.join(dir, 'cli'), label: 'cli' })
    const install = vi.fn()

    const { createBuild } = await loadBuild({ ...options(), install })

    await expect(createBuild({} as never).publish()).resolves.toBe('cli')
    expect(install).not.toHaveBeenCalled()
  })

  it('does not use a @kubb/build in a folder above the cache', async () => {
    await installFake({ root: path.join(dir, 'home'), label: 'stray' })
    const install = vi.fn(async ({ dir: target }: { dir: string; version: string }) => installFake({ root: target, label: 'fetched' }))

    const { createBuild } = await loadBuild({ ...options(), cacheDir: path.join(dir, 'home', 'cache'), install })

    await expect(createBuild({} as never).publish()).resolves.toBe('fetched')
    expect(install).toHaveBeenCalledOnce()
  })

  it('fetches the version matching the CLI into the cache when the project has none, once', async () => {
    const install = vi.fn(async ({ dir: target }: { dir: string; version: string }) => installFake({ root: target, label: 'fetched' }))
    const onFetch = vi.fn()

    const { createBuild } = await loadBuild({ ...options(), install, onFetch })
    await loadBuild({ ...options(), install })

    await expect(createBuild({} as never).publish()).resolves.toBe('fetched')
    expect(install).toHaveBeenCalledExactlyOnceWith({ dir: path.join(dir, 'cache', '5.40.0'), version: '5.40.0' })
    expect(onFetch).toHaveBeenCalledWith('Fetching @kubb/build@5.40.0, since the project does not install it')
  })

  it('asks to add @kubb/build as a devDependency when the fetch fails', async () => {
    const install = vi.fn().mockRejectedValue(new Error('`npm install` failed with exit code 1: 403 Forbidden'))

    await expect(loadBuild({ ...options(), install })).rejects.toMatchObject({
      message: 'Missing dependency: @kubb/build. Could not fetch @kubb/build@5.40.0: `npm install` failed with exit code 1: 403 Forbidden',
      diagnostic: { code: 'KUBB_MISSING_DEPENDENCY', help: 'Add @kubb/build as a devDependency: npm i -D @kubb/build@5.40.0' },
    })
  })

  it('installs with npm into the cache, without install scripts or the CI key, and leaves no staging folder', async () => {
    mockNpm()

    const { createBuild } = await loadBuild(options())

    await expect(createBuild({} as never).publish()).resolves.toBe('fetched')
    expect(x).toHaveBeenCalledExactlyOnceWith(
      'npm',
      ['install', '--ignore-scripts', '--no-audit', '--no-fund', '@kubb/build@5.40.0'],
      expect.objectContaining({ nodeOptions: expect.objectContaining({ env: { KUBB_TOKEN: undefined } }) }),
    )
    await expect(readdir(path.join(dir, 'cache'))).resolves.toEqual(['5.40.0'])
  })

  it('keeps the install of another run that finished first', async () => {
    mockNpm({ before: () => installFake({ root: path.join(dir, 'cache', '5.40.0'), label: 'other run' }) })

    const { createBuild } = await loadBuild(options())

    await expect(createBuild({} as never).publish()).resolves.toBe('other run')
    await expect(readdir(path.join(dir, 'cache'))).resolves.toEqual(['5.40.0'])
  })

  it('reports the end of the npm output when the install fails, and leaves no staging folder', async () => {
    mockNpm({ exitCode: 1, stderr: 'npm error 403 Forbidden' })

    await expect(loadBuild(options())).rejects.toThrow('Could not fetch @kubb/build@5.40.0: `npm install` failed with exit code 1:\nnpm error 403 Forbidden')
    await expect(readdir(path.join(dir, 'cache'))).resolves.toEqual([])
  })

  it('reports a cache folder that exists without the package in it', async () => {
    mockNpm({ before: () => mkdir(path.join(dir, 'cache', '5.40.0', 'leftover'), { recursive: true }) })

    await expect(loadBuild(options())).rejects.toThrow('Could not fetch @kubb/build@5.40.0')
  })
})
