import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pack } from './pack.ts'
import { readManifest, readTarEntries } from './testing.ts'

const projectRoots: Array<string> = []
afterEach(async () => {
  for (const root of projectRoots.splice(0)) await rm(root, { recursive: true, force: true })
})

describe('pack', () => {
  it('packs the sources, a dist build and a manifest whose barrel fields point at dist/index', async () => {
    const bytes = await pack({
      files: { 'src/index.ts': 'export const answer = 42' },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: { typescript: '^5.0.0' } },
    })

    const entries = readTarEntries(gunzipSync(bytes))
    expect(entries.map((entry) => entry.path)).toStrictEqual([
      'package/package.json',
      'package/src/index.ts',
      'package/dist/index.cjs',
      'package/dist/index.mjs',
    ])
    expect(entries[1]?.content).toBe('export const answer = 42')
    expect(readManifest(bytes)).toStrictEqual({
      name: '@kubb/build-test',
      version: '1.2.3',
      peerDependencies: { typescript: '^5.0.0' },
      type: 'module',
      main: './dist/index.cjs',
      module: './dist/index.mjs',
      exports: { '.': { import: './dist/index.mjs', require: './dist/index.cjs' }, './*': { import: './dist/*.mjs', require: './dist/*.cjs' } },
    })
  })

  it('normalizes absolute generated file paths', async () => {
    const bytes = await pack({
      files: { '/home/runner/work/plugins/plugins/examples/advanced/src/gen/index.ts': 'export {}' },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: {} },
    })

    const tarball = gunzipSync(bytes).toString('utf8')
    expect(tarball).toContain('package/src/gen/index.ts')
    expect(tarball).not.toContain('package/home/runner')
  })

  it('preserves nested dist output paths from an unbundled multi-file build', async () => {
    const bytes = await pack({
      files: {
        'src/index.ts': "export { helper } from './nested/helper.ts'",
        'src/nested/helper.ts': 'export const helper = 1',
      },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: {} },
    })

    const paths = readTarEntries(gunzipSync(bytes)).map((entry) => entry.path)
    expect(paths).toContain('package/dist/nested/helper.mjs')
    expect(paths).toContain('package/dist/nested/helper.cjs')
  })

  it('ignores a tsdown config in the project', async () => {
    const project = await mkdtemp(join(tmpdir(), 'kubb-build-tsdown-'))
    projectRoots.push(project)
    await writeFile(join(project, 'tsdown.config.mjs'), "export default { outExtensions: () => ({ js: '.js' }) }\n")
    using _ = vi.spyOn(process, 'cwd').mockReturnValue(project)

    const bytes = await pack({
      files: { 'src/index.ts': 'export const answer = 42' },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: {} },
    })

    expect(readTarEntries(gunzipSync(bytes)).map((entry) => entry.path)).toContain('package/dist/index.mjs')
  })
})
