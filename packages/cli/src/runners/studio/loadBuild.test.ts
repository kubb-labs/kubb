import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBuild } from './loadBuild.ts'

let dir: string

/** Writes a fake `@kubb/build` under `root` whose `build()` answers `label`. */
async function installFake(root: string, label: string): Promise<void> {
  const packageDir = path.join(root, 'node_modules', '@kubb', 'build')
  await mkdir(path.join(packageDir, 'dist'), { recursive: true })
  await writeFile(
    path.join(packageDir, 'package.json'),
    JSON.stringify({ name: '@kubb/build', type: 'module', exports: { '.': { import: { default: './dist/index.js' } }, './package.json': './package.json' } }),
  )
  await writeFile(path.join(packageDir, 'dist', 'index.js'), `export const build = async () => ${JSON.stringify(label)}\n`)
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'kubb-load-build-'))
  await Promise.all(['project', 'cli', 'cache'].map((name) => mkdir(path.join(dir, name))))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('loadBuild', () => {
  const options = () => ({ roots: [path.join(dir, 'project')], cliRoot: path.join(dir, 'cli'), cacheDir: path.join(dir, 'cache'), version: '5.40.0' })

  it('uses the @kubb/build the project installs, without fetching', async () => {
    await installFake(path.join(dir, 'project'), 'project')
    await installFake(path.join(dir, 'cli'), 'cli')
    const install = vi.fn()

    const { build } = await loadBuild({ ...options(), install })

    await expect(build({} as never)).resolves.toBe('project')
    expect(install).not.toHaveBeenCalled()
  })

  it('fetches the version matching the CLI into the cache when the project has none, once', async () => {
    const install = vi.fn(async ({ dir: target }: { dir: string; version: string }) => installFake(target, 'fetched'))
    const onFetch = vi.fn()

    const { build } = await loadBuild({ ...options(), install, onFetch })
    await loadBuild({ ...options(), install })

    await expect(build({} as never)).resolves.toBe('fetched')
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
})
