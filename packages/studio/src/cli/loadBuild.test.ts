import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBuild } from './loadBuild.ts'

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
  // A `KUBB_BUILD_PATH` on the machine would otherwise win over the fixtures.
  vi.stubEnv('KUBB_BUILD_PATH', '')
  dir = await mkdtemp(path.join(tmpdir(), 'kubb-load-build-'))
  await Promise.all(['project', 'cli'].map((name) => mkdir(path.join(dir, name))))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(dir, { recursive: true, force: true })
})

describe('loadBuild', () => {
  const options = () => ({ roots: [path.join(dir, 'project')], studioRoot: path.join(dir, 'cli'), version: '5.40.0' })

  it('uses the @kubb/build the project installs', async () => {
    await installFake({ root: path.join(dir, 'project'), label: 'project' })
    await installFake({ root: path.join(dir, 'cli'), label: 'cli' })

    const { createBuild } = await loadBuild(options())

    await expect(createBuild({} as never).publish()).resolves.toBe('project')
  })

  it('uses the @kubb/build in a folder above the project, as a workspace hoists it', async () => {
    await installFake({ root: dir, label: 'hoisted' })

    const { createBuild } = await loadBuild({ ...options(), roots: [path.join(dir, 'project', 'packages', 'api')] })

    await expect(createBuild({} as never).publish()).resolves.toBe('hoisted')
  })

  it('uses the @kubb/build in extraRoot before the one next to the CLI', async () => {
    await mkdir(path.join(dir, 'extra'))
    await installFake({ root: path.join(dir, 'extra'), label: 'extra' })
    await installFake({ root: path.join(dir, 'cli'), label: 'cli' })

    const { createBuild } = await loadBuild({ ...options(), extraRoot: path.join(dir, 'extra') })

    await expect(createBuild({} as never).publish()).resolves.toBe('extra')
  })

  it('prefers the project over extraRoot', async () => {
    await mkdir(path.join(dir, 'extra'))
    await installFake({ root: path.join(dir, 'project'), label: 'project' })
    await installFake({ root: path.join(dir, 'extra'), label: 'extra' })

    const { createBuild } = await loadBuild({ ...options(), extraRoot: path.join(dir, 'extra') })

    await expect(createBuild({} as never).publish()).resolves.toBe('project')
  })

  it('uses the @kubb/build next to the CLI when the project has none', async () => {
    await installFake({ root: path.join(dir, 'cli'), label: 'cli' })

    const { createBuild } = await loadBuild(options())

    await expect(createBuild({} as never).publish()).resolves.toBe('cli')
  })

  it('asks to add @kubb/build as a devDependency when it is not installed', async () => {
    await expect(loadBuild(options())).rejects.toMatchObject({
      message: 'Missing dependency: @kubb/build. `kubb studio build` needs it to pack and publish a build.',
      diagnostic: { code: 'KUBB_MISSING_DEPENDENCY', help: 'Add @kubb/build as a devDependency: npm i -D @kubb/build@5.40.0' },
    })
  })
})
