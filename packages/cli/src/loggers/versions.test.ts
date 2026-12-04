import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { version } from '../../package.json'
import { readVersions } from './versions.ts'

const dirs: Array<string> = []

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function project(packages: Record<string, { version: string; extension: boolean }>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'kubb-versions-'))
  dirs.push(root)
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(Object.keys(packages).map((name) => [name, '*'])) }))
  for (const [name, { version: packageVersion, extension }] of Object.entries(packages)) {
    const dir = path.join(root, 'node_modules', name)
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name, version: packageVersion }))
    // A real manifest, so the test does not depend on what makes one valid.
    if (extension) await copyFile(path.resolve(import.meta.dirname, '../../../parser-md/kubb-extension.json'), path.join(dir, 'kubb-extension.json'))
  }
  return root
}

describe('readVersions', () => {
  it('lists the Kubb version and only the dependencies that ship a kubb-extension.json', async () => {
    const root = await project({ 'kubb-parser-docs': { version: '5.1.0', extension: true }, 'left-pad': { version: '1.3.0', extension: false } })

    const versions = await readVersions(root)

    expect(versions.kubb).toBe(version)
    expect(versions.packages).toHaveProperty('kubb-parser-docs', '5.1.0')
    expect(versions.packages).not.toHaveProperty('left-pad')
  })
})
