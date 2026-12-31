import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readVersions } from './versions.ts'

const dirs: Array<string> = []

const manifest = {
  kind: 'plugin',
  name: 'docs',
  export: 'pluginDocs',
  displayName: 'Docs',
  description: 'Writes docs files from the Kubb AST.',
  category: 'docs',
  compatibility: { kubb: '>=5.0.0', node: '>=22' },
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function project(packages: Record<string, { version: string; extension: boolean }>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'kubb-versions-'))
  dirs.push(root)
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(Object.keys(packages).map((name) => [name, '*'])) }))
  await Promise.all(
    Object.entries(packages).map(async ([name, { version: packageVersion, extension }]) => {
      const dir = path.join(root, 'node_modules', name)
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name, version: packageVersion }))
      if (extension) await writeFile(path.join(dir, 'kubb-extension.json'), JSON.stringify(manifest))
    }),
  )
  return root
}

describe('readVersions', () => {
  it('lists the Kubb version and only the dependencies that ship a kubb-extension.json', async () => {
    const root = await project({ 'kubb-plugin-docs': { version: '5.1.0', extension: true }, 'left-pad': { version: '1.3.0', extension: false } })

    const versions = await readVersions({ root, version: '6.0.0' })

    expect(versions.kubb).toBe('6.0.0')
    expect(versions.packages).toHaveProperty('kubb-plugin-docs', '5.1.0')
    expect(versions.packages).not.toHaveProperty('left-pad')
  })
})
