import { existsSync, mkdtempSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { gunzipSync } from 'node:zlib'
import { defineExtension, resolveCacheDir } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { x } from 'tinyexec'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hashOf } from './generations.ts'
import type { SnapshotUploadMetadata } from './protocol.ts'
import { createSnapshot, createSnapshotPackage, loadTsdown } from './snapshot.ts'
import { projectConfig as makeConfig } from './testing.ts'

// Passes through, so `output.postGenerate` still runs, unless a test stubs one call.
vi.mock('tinyexec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tinyexec')>()
  return { ...actual, x: vi.fn(actual.x) }
})

const missingTsdown = Object.assign(new Error("Cannot find package 'tsdown' imported from /project"), { code: 'ERR_MODULE_NOT_FOUND' })

const projectRoots: Array<string> = []
function projectConfig(options: Parameters<typeof makeConfig>[0] = {}) {
  if (options.projectRoot) return makeConfig(options)
  const projectRoot = mkdtempSync(join(tmpdir(), 'kubb-snapshot-test-'))
  projectRoots.push(projectRoot)
  return makeConfig({ ...options, projectRoot })
}
afterEach(async () => {
  for (const root of projectRoots.splice(0))
    await Promise.all([rm(root, { recursive: true, force: true }), rm(resolveCacheDir(root), { recursive: true, force: true })])
})

/**
 * Reads back the path (USTAR `prefix` + `name`) and content of every entry in a tarball.
 */
function readTarEntries(tar: Buffer): Array<{ path: string; content: string }> {
  const entries: Array<{ path: string; content: string }> = []
  let offset = 0

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
    const size = Number.parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim(), 8)
    offset += 512

    entries.push({ path: prefix ? `${prefix}/${name}` : name, content: tar.subarray(offset, offset + size).toString('utf8') })
    offset += Math.ceil(size / 512) * 512
  }

  return entries
}

type Manifest = {
  name: string
  version: string
  peerDependencies: Record<string, string>
  type: string
  main?: string
  module?: string
  exports: Record<string, { import: string; require: string }>
}

function readManifest(bytes: Buffer): Manifest {
  const entry = readTarEntries(gunzipSync(bytes)).find(({ path }) => path === 'package/package.json')
  if (!entry) throw new Error('Tarball has no package/package.json')

  return JSON.parse(entry.content) as Manifest
}

describe('createSnapshotPackage', () => {
  it('packs the sources, a dist build and a manifest whose barrel fields point at dist/index', async () => {
    const bytes = await createSnapshotPackage({
      files: { 'src/index.ts': 'export const answer = 42' },
      packageInfo: { name: '@kubb/snapshot-test', version: '1.2.3', peerDependencies: { typescript: '^5.0.0' } },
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
      name: '@kubb/snapshot-test',
      version: '1.2.3',
      peerDependencies: { typescript: '^5.0.0' },
      type: 'module',
      main: './dist/index.cjs',
      module: './dist/index.mjs',
      exports: { '.': { import: './dist/index.mjs', require: './dist/index.cjs' }, './*': { import: './dist/*.mjs', require: './dist/*.cjs' } },
    })
  })

  it('normalizes absolute generated file paths', async () => {
    const bytes = await createSnapshotPackage({
      files: { '/home/runner/work/plugins/plugins/examples/advanced/src/gen/index.ts': 'export {}' },
      packageInfo: { name: '@kubb/snapshot-test', version: '1.2.3', peerDependencies: {} },
    })

    const tarball = gunzipSync(bytes).toString('utf8')
    expect(tarball).toContain('package/src/gen/index.ts')
    expect(tarball).not.toContain('package/home/runner')
  })

  it('preserves nested dist output paths from an unbundled multi-file build', async () => {
    const bytes = await createSnapshotPackage({
      files: {
        'src/index.ts': "export { helper } from './nested/helper.ts'",
        'src/nested/helper.ts': 'export const helper = 1',
      },
      packageInfo: { name: '@kubb/snapshot-test', version: '1.2.3', peerDependencies: {} },
    })

    const paths = readTarEntries(gunzipSync(bytes)).map((entry) => entry.path)
    expect(paths).toContain('package/dist/nested/helper.mjs')
    expect(paths).toContain('package/dist/nested/helper.cjs')
  })

  it('ignores a tsdown config in the project', async () => {
    const project = await mkdtemp(join(tmpdir(), 'kubb-snapshot-tsdown-'))
    projectRoots.push(project)
    await writeFile(join(project, 'tsdown.config.mjs'), "export default { outExtensions: () => ({ js: '.js' }) }\n")
    using _ = vi.spyOn(process, 'cwd').mockReturnValue(project)

    const bytes = await createSnapshotPackage({
      files: { 'src/index.ts': 'export const answer = 42' },
      packageInfo: { name: '@kubb/snapshot-test', version: '1.2.3', peerDependencies: {} },
    })

    expect(readTarEntries(gunzipSync(bytes)).map((entry) => entry.path)).toContain('package/dist/index.mjs')
  })

  it('builds with the tsdown on PATH when the project has none', async () => {
    vi.mocked(x).mockResolvedValueOnce({ exitCode: 0, stdout: '', stderr: '' } as never)

    const build = await loadTsdown({ load: () => Promise.reject(missingTsdown), detect: async () => 'tsdown' })
    await build({ configFile: '/work/tsdown.config.mjs' })

    expect(vi.mocked(x)).toHaveBeenCalledWith(
      'tsdown',
      ['--config', '/work/tsdown.config.mjs', '--logLevel', 'error'],
      expect.objectContaining({ throwOnError: false }),
    )
  })

  it('names the build error when the tsdown on PATH fails, without its stack', async () => {
    const stderr = ' ERROR  Error: Build failed with 1 error:\n[PARSE_ERROR] Unexpected token\n    at build (file:///tsdown/rolldown/index.mjs:48:22)'
    vi.mocked(x).mockResolvedValueOnce({ exitCode: 1, stdout: '', stderr } as never)

    const build = await loadTsdown({ load: () => Promise.reject(missingTsdown), detect: async () => 'tsdown' })

    await expect(build({ configFile: '/work/tsdown.config.mjs' })).rejects.toMatchObject({
      message: "Could not build the snapshot's dist files:  ERROR  Error: Build failed with 1 error:\n[PARSE_ERROR] Unexpected token",
    })
  })

  it('asks to install tsdown when neither the project nor PATH has it', async () => {
    await expect(loadTsdown({ load: () => Promise.reject(missingTsdown), detect: async () => null })).rejects.toMatchObject({
      diagnostic: { help: 'Run `npm i -D tsdown` in the project, or `npm i -g tsdown` in CI. kubb-labs/action installs it for you.' },
    })
  })

  it('keeps other load errors, such as a dependency tsdown itself misses', async () => {
    const missing = Object.assign(new Error("Cannot find package 'rolldown' imported from /node_modules/tsdown/dist/index.mjs"), {
      code: 'ERR_MODULE_NOT_FOUND',
    })

    await expect(loadTsdown({ load: () => Promise.reject(missing) })).rejects.toBe(missing)
  })
})

describe('createSnapshot', () => {
  const options = { apiKey: 'kubb_key', id: 'gh:1:pr-2', name: 'acme/api#2', packageName: '@acme/api', version: '1.0.0', commit: 'abc' }
  const published = {
    id: 'snap-1',
    url: '/packages/ci/acme-api.tgz',
    snapshotIdUrl: '/snapshots/snap-1.tgz',
    expiresAt: '2026-12-28T00:00:00.000Z',
    agent: { id: 'agent-1', name: 'ci', slug: 'ci' },
  }

  it('sends one multipart request with the metadata, the agent-compatible hashes and the tarball', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot: published }, { status: 201 }))

    await expect(createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).resolves.toStrictEqual(published)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/snapshots')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_key')
    expect(new Headers(init.headers).get('prefer')).toBe('respond-async')
    expect(init.redirect).toBe('error')
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = init.body as FormData
    expect(JSON.parse(String(body.get('metadata'))) as SnapshotUploadMetadata).toStrictEqual({
      id: 'gh:1:pr-2',
      name: 'acme/api#2',
      packageName: '@acme/api',
      version: '1.0.0',
      commit: 'abc',
      hashes: { 'src/gen/pet.ts': hashOf('export const pet = 1\n') },
      peerDependencies: { '@kubb/plugin-barrel': expect.any(String) },
    })
    expect(readManifest(Buffer.from(await (body.get('tarball') as Blob).arrayBuffer()))).toMatchObject({ name: '@acme/api', version: '1.0.0' })
  })

  it('declares a third-party plugin by the package that ships its manifest', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-snapshot-project-'))
    const dir = join(projectRoot, 'node_modules', '@acme', 'kubb-plugin-x')
    await mkdir(dir, { recursive: true })
    await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ devDependencies: { '@acme/kubb-plugin-x': '^1.0.0' } }))
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: '@acme/kubb-plugin-x', version: '1.2.3' }))
    await writeFile(
      join(dir, 'kubb-extension.json'),
      JSON.stringify({ kind: 'plugin', name: 'plugin-x', export: 'pluginX', displayName: 'X', description: 'Generates X.' }),
    )
    const config = projectConfig({ projectRoot })
    const pluginX = defineExtension({ kind: 'plugin', meta: { name: 'plugin-x' }, hooks: {} })()
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot: published }, { status: 201 }))

    try {
      await createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [{ ...config, plugins: [...config.plugins, pluginX] }] })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(String(body.get('metadata'))) as SnapshotUploadMetadata).peerDependencies).toStrictEqual({
      '@kubb/plugin-barrel': expect.any(String),
      '@acme/kubb-plugin-x': '1.2.3',
    })
  })

  it('packs the output after output.postGenerate ran, like kubb generate', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-snapshot-project-'))
    const rewrite = `node -e "require('fs').writeFileSync('src/gen/pet.ts', 'export const pet = 2')"`
    const config = projectConfig({ projectRoot })
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot: published }, { status: 201 }))

    try {
      await createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [{ ...config, output: { ...config.output, postGenerate: [rewrite] } }] })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(String(body.get('metadata'))) as SnapshotUploadMetadata).hashes).toStrictEqual({ 'src/gen/pet.ts': hashOf('export const pet = 2') })
  })

  it('packs the output of every config entry into the one package', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-snapshot-test-'))
    const configs = [projectConfig({ projectRoot }), projectConfig({ projectRoot, fileName: 'order.ts', content: 'export const order = 1' })]
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot: published }, { status: 201 }))

    try {
      await createSnapshot({ ...options, studioUrl: 'https://studio.test', configs })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(Object.keys((JSON.parse(String(body.get('metadata'))) as SnapshotUploadMetadata).hashes).sort()).toStrictEqual([
      'src/gen/order.ts',
      'src/gen/pet.ts',
    ])
  })

  it('generates the other config entries when one fails, then fails without publishing', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-snapshot-test-'))
    const parse = async () => {
      throw new Error('Cannot read the spec')
    }
    const broken = { ...projectConfig({ projectRoot }), adapter: createMockedAdapter({ parse }) }
    const configs = [broken, projectConfig({ projectRoot, fileName: 'order.ts' })]
    using fetchMock = vi.spyOn(globalThis, 'fetch')

    try {
      await expect(createSnapshot({ ...options, studioUrl: 'https://studio.test', configs })).rejects.toThrow('Cannot read the spec')
      expect(existsSync(join(projectRoot, 'src/gen/order.ts'))).toBe(true)
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['no snapshot', {}],
    ['a snapshot without a url', { snapshot: { ...published, url: undefined } }],
    ['a snapshot without an agent', { snapshot: { ...published, agent: undefined } }],
    ['changes without file lists', { snapshot: { ...published, changes: { base: null } } }],
    ['a webUrl that is not a string', { snapshot: { ...published, webUrl: 42 } }],
    ['branchChanges with a base that is not an object', { snapshot: { ...published, branchChanges: { base: 'main', added: [], changed: [], removed: [] } } }],
  ])('throws when Studio answers with %s', async (_label, body) => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body, { status: 201 }))

    await expect(createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).rejects.toThrow(
      'Kubb Studio returned no snapshot (status 201)',
    )
  })

  it('returns a snapshot whose optional fields are well formed', async () => {
    const changes = { base: null, added: ['src/gen/pet.ts'], changed: [], removed: [] }
    const snapshot = { ...published, webUrl: '/acme/api/2', changes, branchChanges: { ...changes, baseFound: false } }
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot }, { status: 201 }))

    await expect(createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).resolves.toStrictEqual(snapshot)
  })

  it('sends the repository and the pull request of the CI run', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ snapshot: published }, { status: 201 }))

    await createSnapshot({ ...options, repository: 'acme/api', pullRequestNumber: 2, studioUrl: 'https://studio.test', configs: [projectConfig()] })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String((init.body as FormData).get('metadata'))) as SnapshotUploadMetadata).toMatchObject({
      repository: 'acme/api',
      pullRequestNumber: 2,
    })
  })

  describe('when Studio stores the snapshot in the background', () => {
    const accepted = (headers?: HeadersInit) => Response.json({ snapshot: published }, { status: 202, headers })
    const pending = (headers?: HeadersInit) => new Response(null, { status: 202, headers })

    /**
     * Runs `createSnapshot` on a fake clock and returns the seconds between the answer to each request and the next request.
     */
    async function publish(responses: Array<() => Response>, fallback: () => Response = () => new Response(null, { status: 200 })) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      const waits: Array<number> = []
      let answeredAt = 0
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        if (fetchMock.mock.calls.length > 1) waits.push((Date.now() - answeredAt) / 1000)
        answeredAt = Date.now()
        return (responses.shift() ?? fallback)()
      })

      let settled = false
      const result = createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).finally(() => {
        settled = true
      })
      result.catch(() => {})
      while (!settled) {
        await vi.advanceTimersByTimeAsync(500)
        await new Promise((resolve) => setImmediate(resolve))
      }

      return { result, waits, fetchMock }
    }

    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it('polls the status of the snapshot with the CI key until Studio answers 200', async () => {
      const { result, waits, fetchMock } = await publish([accepted, pending])

      await expect(result).resolves.toStrictEqual(published)
      expect(waits).toStrictEqual([2, 2])
      const [url, init] = fetchMock.mock.calls[2] as [URL, RequestInit]
      expect(url.href).toBe('https://api.studio.test/v1/snapshots/snap-1')
      expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_key')
      expect(init.redirect).toBe('error')
    })

    it('waits as long as Retry-After asks, between one and 30 seconds', async () => {
      const { waits } = await publish([
        () => accepted({ 'retry-after': '5' }),
        () => pending({ 'retry-after': '0' }),
        () => pending({ 'retry-after': '600' }),
        () => pending({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }),
      ])

      expect(waits).toStrictEqual([5, 1, 30, 2])
    })

    it('fails with the reason when Studio answers 409 for a failed run', async () => {
      const { result, fetchMock } = await publish([accepted, pending, () => Response.json({ message: 'Storage is full' }, { status: 409 })])

      await expect(result).rejects.toThrow('Kubb Studio did not store the snapshot (status 409): Storage is full')
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('polls again after a poll that cannot reach Studio, since the snapshot is already accepted', async () => {
      const unreachable = () => {
        throw new TypeError('fetch failed')
      }
      const { result, fetchMock } = await publish([accepted, unreachable, pending])

      await expect(result).resolves.toStrictEqual(published)
      expect(fetchMock).toHaveBeenCalledTimes(4)
    })

    it('names the last poll error when Studio stays unreachable for five minutes', async () => {
      const { result } = await publish([accepted], () => {
        throw new TypeError('fetch failed')
      })

      await expect(result).rejects.toThrow('Kubb Studio did not store the snapshot within 5 minutes: fetch failed')
    })

    it('stops polling after five minutes', async () => {
      const { result, waits } = await publish([accepted], pending)

      await expect(result).rejects.toThrow('Kubb Studio did not store the snapshot within 5 minutes')
      expect(waits.reduce((sum, wait) => sum + wait, 0)).toBe(299)
      expect(waits).toHaveLength(150)
    })

    it('polls a last time a second before the five minute limit, with a request limit that fits the time left', async () => {
      const slow = () => pending({ 'retry-after': '30' })
      const timeouts = vi.spyOn(AbortSignal, 'timeout')

      const { result, waits } = await publish([() => accepted({ 'retry-after': '30' }), ...Array.from({ length: 9 }, () => slow)])

      await expect(result).resolves.toStrictEqual(published)
      expect(waits).toStrictEqual([...Array.from({ length: 9 }, () => 30), 29])
      // The upload, nine polls with the full limit, and the last poll.
      expect(timeouts.mock.calls.map(([ms]) => ms)).toStrictEqual([120_000, ...Array.from({ length: 9 }, () => 30_000), 1_000])
    })
  })

  it('names the upgrade page when Studio refuses the snapshot over a limit', async () => {
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ message: 'Snapshot limit reached', data: { upgradeUrl: 'https://kubb.studio/billing' } }, { status: 402 }))

    await expect(createSnapshot({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).rejects.toThrow(
      'Kubb Studio refused the snapshot (status 402): Snapshot limit reached. Upgrade at https://kubb.studio/billing.',
    )
  })
})
