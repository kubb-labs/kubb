import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readInstalledExtensions } from './extensions.ts'

const manifest = await readFile(path.resolve(import.meta.dirname, '../../adapter-oas/kubb-extension.json'), 'utf8')

let root: string

// A project with `kubb`, and the oas adapter in `dir`, relative to the project root.
async function project(dir: string, devDependencies: Record<string, string> = {}): Promise<string> {
  root = await mkdtemp(path.join(tmpdir(), 'kubb-extensions-'))
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'app', devDependencies: { kubb: '5.31.0', ...devDependencies } }))
  await mkdir(path.join(root, 'node_modules/kubb'), { recursive: true })
  await writeFile(path.join(root, 'node_modules/kubb/package.json'), JSON.stringify({ name: 'kubb', version: '5.31.0' }))
  const adapter = path.join(root, dir, '@kubb/adapter-oas')
  await mkdir(adapter, { recursive: true })
  await writeFile(path.join(adapter, 'package.json'), JSON.stringify({ name: '@kubb/adapter-oas', version: '5.31.0' }))
  await writeFile(path.join(adapter, 'kubb-extension.json'), manifest)

  return root
}

describe('readInstalledExtensions', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('marks a bundled extension only kubb reaches as not importable, as in a strict pnpm layout', async () => {
    const extensions = await readInstalledExtensions({ root: await project('node_modules/kubb/node_modules'), source: Promise.resolve('') })

    expect(extensions.get('@kubb/adapter-oas')).toMatchObject({ bundled: true, importable: false })
  })

  it('leaves importable out when the project lists the extension, as Yarn PnP needs', async () => {
    const extensions = await readInstalledExtensions({
      root: await project('node_modules/kubb/node_modules', { '@kubb/adapter-oas': '5.31.0' }),
      source: Promise.resolve(''),
    })

    expect(extensions.get('@kubb/adapter-oas')).not.toHaveProperty('importable')
  })

  it('leaves importable out when the project resolves the extension', async () => {
    const extensions = await readInstalledExtensions({ root: await project('node_modules'), source: Promise.resolve('') })

    expect(extensions.get('@kubb/adapter-oas')).toMatchObject({ bundled: true })
    expect(extensions.get('@kubb/adapter-oas')).not.toHaveProperty('importable')
  })
})
