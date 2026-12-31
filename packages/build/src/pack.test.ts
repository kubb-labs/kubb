import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pack } from './pack.ts'
import { readManifest, readTarEntries } from './testing.ts'

const projectRoots: Array<string> = []
afterEach(async () => {
  await Promise.all(projectRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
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
      'package/dist/index.d.cts',
      'package/dist/index.d.mts',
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
    expect(paths).toContain('package/dist/nested/helper.d.mts')
    expect(paths).toContain('package/dist/nested/helper.d.cts')
  })

  it('builds declarations with types inferred from a package the project installs', async () => {
    const project = await mkdtemp(join(tmpdir(), 'kubb-build-dts-'))
    projectRoots.push(project)
    const dependency = join(project, 'node_modules/schema')
    await mkdir(dependency, { recursive: true })
    await writeFile(join(dependency, 'package.json'), JSON.stringify({ name: 'schema', version: '1.0.0', types: './index.d.ts' }))
    await writeFile(join(dependency, 'index.d.ts'), 'export declare function object<T>(shape: T): { shape: T }\n')
    using _ = vi.spyOn(process, 'cwd').mockReturnValue(project)

    const bytes = await pack({
      files: { 'src/pet.ts': "import { object } from 'schema'\nexport const pet = object({ id: 1 })" },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: {} },
    })

    const declaration = readTarEntries(gunzipSync(bytes)).find(({ path }) => path === 'package/dist/pet.d.mts')
    expect(declaration?.content).toContain('id: number')
    expect(await readdir(project)).toStrictEqual(['node_modules'])
  })

  it('builds declarations for tsx and js files and for files outside src', async () => {
    const bytes = await pack({
      files: {
        'gen/index.ts': "export { helper } from './helper.js'\nexport { view } from './view.tsx'",
        'gen/helper.js': 'export const helper = 1',
        'gen/view.tsx': 'export const view = (id: number) => id',
      },
      packageInfo: { name: '@kubb/build-test', version: '1.2.3', peerDependencies: {} },
    })

    const paths = readTarEntries(gunzipSync(bytes)).map((entry) => entry.path)
    expect(paths).toEqual(expect.arrayContaining(['package/dist/index.d.mts', 'package/dist/helper.d.mts', 'package/dist/view.d.mts']))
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
