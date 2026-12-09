import { existsSync, mkdtempSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { gunzipSync } from 'node:zlib'
import { type BuildUploadMetadata, hashOf } from '@internals/shared'
import { defineExtension, resolveCacheDir } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { build } from './build.ts'
import { projectConfig as makeConfig, readManifest, readTarEntries } from './testing.ts'

const projectRoots: Array<string> = []
function projectConfig(options: Parameters<typeof makeConfig>[0] = {}) {
  if (options.projectRoot) return makeConfig(options)
  const projectRoot = mkdtempSync(join(tmpdir(), 'kubb-build-test-'))
  projectRoots.push(projectRoot)
  return makeConfig({ ...options, projectRoot })
}
afterEach(async () => {
  for (const root of projectRoots.splice(0))
    await Promise.all([rm(root, { recursive: true, force: true }), rm(resolveCacheDir(root), { recursive: true, force: true })])
})

describe('build', () => {
  const options = { apiKey: 'kubb_key', id: 'gh:1:pr-2', name: 'acme/api#2', version: '1.0.0', commit: 'abc' }
  const published = {
    id: 'build-1',
    url: '/packages/ci/acme-api.tgz',
    buildIdUrl: '/builds/build-1.tgz',
    expiresAt: '2026-12-28T00:00:00.000Z',
    runner: { id: 'runner-1', name: 'ci', slug: 'ci' },
  }

  it('publishes from a paired machine a project that has no tsdown in its dependencies or on PATH', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-no-tsdown-'))
    projectRoots.push(projectRoot)
    await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ name: '@acme/api', version: '1.0.0', devDependencies: { kubb: '^5.0.0' } }))
    expect(() => createRequire(join(projectRoot, 'package.json')).resolve('tsdown')).toThrow()
    vi.stubEnv('PATH', dirname(process.execPath))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(projectRoot)
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      const paired = { runnerToken: 'runner-token', id: 'local:1', name: 'laptop (api)' }
      await expect(build({ ...paired, studioUrl: 'https://studio.test', configs: [projectConfig({ projectRoot })] })).resolves.toStrictEqual(published)
    } finally {
      vi.unstubAllEnvs()
    }

    expect(fetchMock.mock.calls[0]![0]).toBe('https://studio.test/api/builds')
    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    const tarball = Buffer.from(await (body.get('tarball') as Blob).arrayBuffer())
    const paths = readTarEntries(gunzipSync(tarball)).map((entry) => entry.path)
    expect(paths).toContain('package/src/gen/pet.ts')
    expect(paths.filter((path) => /^package\/dist\/.+\.(?:mjs|cjs)$/.test(path))).toHaveLength(2)
  })

  it('sends one multipart request with the metadata, the runner-compatible hashes and the tarball', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    await expect(build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).resolves.toStrictEqual(published)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/builds')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_key')
    expect(new Headers(init.headers).get('prefer')).toBe('respond-async')
    expect(init.redirect).toBe('error')
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = init.body as FormData
    expect(JSON.parse(String(body.get('metadata'))) as BuildUploadMetadata).toStrictEqual({
      id: 'gh:1:pr-2',
      name: 'acme/api#2',
      version: '1.0.0',
      commit: 'abc',
      hashes: { 'src/gen/pet.ts': hashOf('export const pet = 1\n') },
      peerDependencies: { '@kubb/plugin-barrel': expect.any(String) },
    })
    // Studio writes the project's package name and the version it works out.
    expect(readManifest(Buffer.from(await (body.get('tarball') as Blob).arrayBuffer()))).toMatchObject({ name: 'kubb-build', version: '0.0.0' })
  })

  it('declares a third-party plugin by the package that ships its manifest', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-project-'))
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
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await build({ ...options, studioUrl: 'https://studio.test', configs: [{ ...config, plugins: [...config.plugins, pluginX] }] })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(String(body.get('metadata'))) as BuildUploadMetadata).peerDependencies).toStrictEqual({
      '@kubb/plugin-barrel': expect.any(String),
      '@acme/kubb-plugin-x': '1.2.3',
    })
  })

  it('packs the output after output.postGenerate ran, like kubb generate', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-project-'))
    const rewrite = `node -e "require('fs').writeFileSync('src/gen/pet.ts', 'export const pet = 2')"`
    const config = projectConfig({ projectRoot })
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await build({ ...options, studioUrl: 'https://studio.test', configs: [{ ...config, output: { ...config.output, postGenerate: [rewrite] } }] })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(String(body.get('metadata'))) as BuildUploadMetadata).hashes).toStrictEqual({ 'src/gen/pet.ts': hashOf('export const pet = 2') })
  })

  it('packs the output of every config entry into the one package', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-test-'))
    const configs = [projectConfig({ projectRoot }), projectConfig({ projectRoot, fileName: 'order.ts', content: 'export const order = 1' })]
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await build({ ...options, studioUrl: 'https://studio.test', configs })
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(Object.keys((JSON.parse(String(body.get('metadata'))) as BuildUploadMetadata).hashes).sort()).toStrictEqual(['src/gen/order.ts', 'src/gen/pet.ts'])
  })

  it('generates the other config entries when one fails, then fails without publishing', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-test-'))
    const parse = async () => {
      throw new Error('Cannot read the spec')
    }
    const broken = { ...projectConfig({ projectRoot }), adapter: createMockedAdapter({ parse }) }
    const configs = [broken, projectConfig({ projectRoot, fileName: 'order.ts' })]
    using fetchMock = vi.spyOn(globalThis, 'fetch')

    try {
      await expect(build({ ...options, studioUrl: 'https://studio.test', configs })).rejects.toThrow('Cannot read the spec')
      expect(existsSync(join(projectRoot, 'src/gen/order.ts'))).toBe(true)
    } finally {
      await Promise.all([rm(projectRoot, { recursive: true, force: true }), rm(resolveCacheDir(projectRoot), { recursive: true, force: true })])
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['no build', {}],
    ['a build without a url', { build: { ...published, url: undefined } }],
    ['a build without a runner', { build: { ...published, runner: undefined } }],
    ['changes without file lists', { build: { ...published, changes: { base: null } } }],
    ['a webUrl that is not a string', { build: { ...published, webUrl: 42 } }],
    ['branchChanges with a base that is not an object', { build: { ...published, branchChanges: { base: 'main', added: [], modified: [], deleted: [] } } }],
  ])('throws when Studio answers with %s', async (_label, body) => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body, { status: 201 }))

    await expect(build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).rejects.toThrow(
      'Kubb Studio returned no build (status 201)',
    )
  })

  it('returns a build whose optional fields are well formed', async () => {
    const changes = { base: null, added: ['src/gen/pet.ts'], modified: [], deleted: [] }
    const stored = { ...published, webUrl: '/acme/api/2', changes, branchChanges: { ...changes, baseFound: false } }
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: stored }, { status: 201 }))

    await expect(build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).resolves.toStrictEqual(stored)
  })

  it('sends the repository and the pull request of the CI run', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    await build({ ...options, repository: 'acme/api', pullRequestNumber: 2, studioUrl: 'https://studio.test', configs: [projectConfig()] })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String((init.body as FormData).get('metadata'))) as BuildUploadMetadata).toMatchObject({
      repository: 'acme/api',
      pullRequestNumber: 2,
    })
  })

  describe('when Studio stores the build in the background', () => {
    const accepted = (headers?: HeadersInit) => Response.json({ build: published }, { status: 202, headers })
    const pending = (headers?: HeadersInit) => new Response(null, { status: 202, headers })

    /**
     * Runs `build` on a fake clock and returns the seconds between the answer to each request and the next request.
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
      const result = build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).finally(() => {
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

    it('polls the status of the build with the CI key until Studio answers 200', async () => {
      const { result, waits, fetchMock } = await publish([accepted, pending])

      await expect(result).resolves.toStrictEqual(published)
      expect(waits).toStrictEqual([2, 2])
      const [url, init] = fetchMock.mock.calls[2] as [URL, RequestInit]
      expect(url.href).toBe('https://api.studio.test/v1/builds/build-1')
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

      await expect(result).rejects.toThrow('Kubb Studio did not store the build (status 409): Storage is full')
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('stops polling after five minutes', async () => {
      const { result, waits } = await publish([accepted], pending)

      await expect(result).rejects.toThrow('Kubb Studio did not store the build within 5 minutes')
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

  it('names the upgrade page when Studio refuses the build over a limit', async () => {
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ message: 'Build limit reached', data: { upgradeUrl: 'https://kubb.studio/billing' } }, { status: 402 }))

    await expect(build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).rejects.toThrow(
      'Kubb Studio refused the build (status 402): Build limit reached. Upgrade at https://kubb.studio/billing.',
    )
  })

  it("sends a paired runner's token to /api/builds and takes the stored answer without polling", async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    await expect(
      build({ runnerToken: 'runner-token', id: 'local:1', name: 'laptop (api)', bump: 'minor', studioUrl: 'https://studio.test', configs: [projectConfig()] }),
    ).resolves.toStrictEqual(published)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://studio.test/api/builds')
    const headers = new Headers(init.headers)
    expect(headers.get('authorization')).toBe('Bearer runner-token')
    expect(headers.get('x-api-key')).toBeNull()
    expect(headers.get('prefer')).toBeNull()
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(JSON.parse(String((init.body as FormData).get('metadata')))).toMatchObject({ id: 'local:1', bump: 'minor' })
  })

  it("passes on Studio's message when it refuses the version, with what to change", async () => {
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ message: 'Version 1.0.0 already exists in this project. Pick a higher version.' }, { status: 409 }))

    await expect(build({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })).rejects.toMatchObject({
      message: 'Kubb Studio refused the build (status 409): Version 1.0.0 already exists in this project. Pick a higher version.',
      diagnostic: { help: expect.stringContaining('--bump') },
    })
  })
})
