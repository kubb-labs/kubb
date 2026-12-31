import { existsSync, mkdtempSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { gunzipSync } from 'node:zlib'
import { type BuildUploadMetadata, hashOf } from '@kubb/core/internal'
import { createKubb, createRun, defineExtension } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBuild } from './build.ts'
import { projectConfig as makeConfig, readManifest, readTarEntries } from './testing.ts'

// The real one still runs, and a test can check its options.
vi.mock('@kubb/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@kubb/core')>()
  return { ...actual, createKubb: vi.fn(actual.createKubb) }
})

const projectRoots: Array<string> = []
function projectConfig(options: Parameters<typeof makeConfig>[0] = {}) {
  if (options.projectRoot) return makeConfig(options)
  const projectRoot = mkdtempSync(join(tmpdir(), 'kubb-build-test-'))
  projectRoots.push(projectRoot)
  return makeConfig({ ...options, projectRoot })
}
afterEach(async () => {
  await Promise.all(projectRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('createBuild', () => {
  const options = { apiKey: 'kubb_key', id: 'gh:1:pr-2', name: 'acme/api#2', version: '1.0.0', commit: 'abc' }
  const published = {
    id: 'build-1',
    url: '/packages/ci/acme-api.tgz',
    buildIdUrl: '/builds/build-1.tgz',
    expiresAt: '2026-12-28T00:00:00.000Z',
    runner: { id: 'runner-1', name: 'ci', slug: 'ci' },
  }

  it('packs a project that has no tsdown in its dependencies or on PATH', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-no-tsdown-'))
    projectRoots.push(projectRoot)
    await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ name: '@acme/api', version: '1.0.0', devDependencies: { kubb: '^5.0.0' } }))
    expect(() => createRequire(join(projectRoot, 'package.json')).resolve('tsdown')).toThrow("Cannot find module 'tsdown'")
    vi.stubEnv('PATH', dirname(process.execPath))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(projectRoot)
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig({ projectRoot })] }).publish()).resolves.toStrictEqual(
        published,
      )
    } finally {
      vi.unstubAllEnvs()
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    const tarball = Buffer.from(await (body.get('tarball') as Blob).arrayBuffer())
    const paths = readTarEntries(gunzipSync(tarball)).map((entry) => entry.path)
    expect(paths).toContain('package/src/gen/pet.ts')
    expect(paths.filter((path) => /^package\/dist\/.+\.(?:mjs|cjs)$/.test(path))).toHaveLength(2)
  })

  it('sends the CI key and a local identity with bump', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))
    const local = { apiKey: 'kubb_ci_key', id: 'local:1', name: 'laptop (api)', bump: 'minor' as const }

    await createBuild({ ...local, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/builds')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_ci_key')
    const metadata = JSON.parse((init.body as FormData).get('metadata') as string) as BuildUploadMetadata
    expect(metadata).toMatchObject({ id: 'local:1', name: 'laptop (api)', bump: 'minor' })
    expect(metadata).not.toHaveProperty('version')
  })

  it('sends one multipart request with the metadata, the runner-compatible hashes and the tarball', async () => {
    const changes = { base: null, added: ['src/gen/pet.ts'], modified: [], deleted: [] }
    const stored = { ...published, webUrl: '/acme/api/2', changes, branchChanges: { ...changes, baseFound: false } }
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: stored }, { status: 201 }))

    await expect(
      createBuild({ ...options, repository: 'acme/api', pullRequestNumber: 2, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish(),
    ).resolves.toStrictEqual(stored)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/builds')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_key')
    expect(new Headers(init.headers).get('prefer')).toBe('respond-async')
    expect(init.redirect).toBe('error')
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = init.body as FormData
    expect(JSON.parse(body.get('metadata') as string) as BuildUploadMetadata).toStrictEqual({
      id: 'gh:1:pr-2',
      name: 'acme/api#2',
      version: '1.0.0',
      commit: 'abc',
      repository: 'acme/api',
      pullRequestNumber: 2,
      hashes: { 'src/gen/pet.ts': hashOf('export const pet = 1\n') },
      peerDependencies: { '@kubb/plugin-fixture': '1.0.0' },
    })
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
    const pluginX = defineExtension({ kind: 'plugin', meta: { name: 'plugin-x' } })()
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await createBuild({ ...options, studioUrl: 'https://studio.test', configs: [{ ...config, plugins: [...config.plugins, pluginX] }] }).publish()
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(body.get('metadata') as string) as BuildUploadMetadata).peerDependencies).toStrictEqual({
      '@kubb/plugin-fixture': '1.0.0',
      '@acme/kubb-plugin-x': '1.2.3',
    })
  })

  it('packs the output after output.postGenerate ran, like kubb generate', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-project-'))
    const rewrite = `node -e "require('fs').writeFileSync('src/gen/pet.ts', 'export const pet = 2')"`
    const config = projectConfig({ projectRoot })
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await createBuild({
        ...options,
        studioUrl: 'https://studio.test',
        configs: [{ ...config, output: { ...config.output, postGenerate: [rewrite] } }],
      }).publish()
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect((JSON.parse(body.get('metadata') as string) as BuildUploadMetadata).hashes).toStrictEqual({ 'src/gen/pet.ts': hashOf('export const pet = 2') })
  })

  it('fetches a git input with the options of the caller', async () => {
    const git = { publicOnly: true }

    await createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()], git }).generate()

    expect(createKubb).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ git }))
  })

  it('sends the events of the generation to the run of the caller', async () => {
    const run = createRun()

    await createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()], run }).generate()
    run.close()

    expect((await Array.fromAsync(run.events)).at(-1)?.type).toBe('kubb:run:done')
  })

  it('packs the output of every config entry into the one package', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'kubb-build-test-'))
    const configs = [projectConfig({ projectRoot }), projectConfig({ projectRoot, fileName: 'order.ts', content: 'export const order = 1' })]
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))

    try {
      await createBuild({ ...options, studioUrl: 'https://studio.test', configs }).publish()
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(Object.keys((JSON.parse(body.get('metadata') as string) as BuildUploadMetadata).hashes).toSorted()).toStrictEqual([
      'src/gen/order.ts',
      'src/gen/pet.ts',
    ])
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
      await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs }).publish()).rejects.toThrow('Cannot read the spec')
      expect(existsSync(join(projectRoot, 'src/gen/order.ts'))).toBe(true)
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns the build without the optional fields Studio sends as null', async () => {
    const base = { id: 'build-0', version: '1.0.0', createdAt: '2026-01-01T00:00:00.000Z', commit: null, number: null }
    const changes = { base, added: [], modified: ['src/gen/pet.ts'], deleted: [] }
    const stored = { ...published, webUrl: null, number: null, kept: null, changes, branchChanges: null }
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: stored }, { status: 201 }))

    const { commit: _commit, number: _number, ...sentBase } = base
    await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()).resolves.toStrictEqual({
      ...published,
      changes: { ...changes, base: sentBase },
    })
  })

  it('reports a refusal whose message is not text by its status', async () => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ message: { code: 'quota' }, data: null }, { status: 402 }))

    await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()).rejects.toThrow(
      'Kubb Studio refused the build (status 402).',
    )
  })

  it.each([
    ['no build', {}],
    ['a build without a url', { build: { ...published, url: undefined } }],
    ['changes without file lists', { build: { ...published, changes: { base: null } } }],
  ])('throws when Studio answers with %s', async (_label, body) => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body, { status: 201 }))

    await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()).rejects.toThrow(
      'Kubb Studio returned no build (status 201)',
    )
  })

  describe('when Studio stores the build in the background', () => {
    const accepted = (headers: HeadersInit = {}) => Response.json({ build: published }, { status: 202, headers })
    const pending = (headers: HeadersInit = {}) => new Response(null, { status: 202, headers })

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

      const progress = { settled: false }
      const result = createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()
      const settle = async () => {
        await Promise.allSettled([result])
        progress.settled = true
      }
      void settle()
      while (!progress.settled) {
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
  })

  it('names the upgrade page when Studio refuses the build over a limit', async () => {
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ message: 'Build limit reached', data: { upgradeUrl: 'https://kubb.studio/billing' } }, { status: 402 }))

    await expect(createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] }).publish()).rejects.toThrow(
      'Kubb Studio refused the build (status 402): Build limit reached. Upgrade at https://kubb.studio/billing.',
    )
  })

  describe("passes on Studio's refusal, with help only where its message does not say what to do", () => {
    const versionHelp = 'Pass another --package-version or --bump, or leave both out for the next version.'
    let refused: ReturnType<typeof createBuild> | undefined

    it.each([
      { label: 'a rejected key', status: 401, message: 'Unauthorized: Invalid API key', help: 'Check KUBB_TOKEN and the project it builds.' },
      {
        label: 'a bump in a date project',
        status: 400,
        message: 'This project uses date versions, which Studio picks itself. Leave out bump.',
        help: undefined,
      },
      { label: 'an invalid version', status: 400, message: '1.0 is not a valid version. Use semver, such as 1.2.0 or 2.0.0-beta.1.', help: versionHelp },
      {
        label: 'a CI runner of another project',
        status: 409,
        message: 'This CI runner belongs to project api. Use a token for project api, pass another --id, or delete the runner in Kubb Studio.',
        help: undefined,
      },
      { label: 'a version that exists', status: 409, message: 'Version 1.0.0 already exists in this project. Pick a higher version.', help: versionHelp },
      { label: 'a limit, ending in !', status: 402, message: 'Build limit reached!', help: 'Check your plan, then try again.' },
    ])('$label', async ({ status, message, help }) => {
      using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ message }, { status }))
      // One build for every row, so each publish only uploads the tarball packed once.
      refused ??= createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })

      const error = await refused.publish().catch((caught: unknown) => caught)

      expect(error).toMatchObject({ message: `Kubb Studio refused the build (status ${status}): ${message.replace(/[.!?]$/, '')}.` })
      expect((error as { diagnostic: { help?: string } }).diagnostic.help).toBe(help)
    })
  })

  it('generates and packs without uploading, and publishes what those steps made', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ build: published }, { status: 201 }))
    const build = createBuild({ ...options, studioUrl: 'https://studio.test', configs: [projectConfig()] })

    const generated = await build.generate()
    const tarball = await build.pack()

    expect(generated.files).toStrictEqual({ 'src/gen/pet.ts': 'export const pet = 1\n' })
    expect(readManifest(tarball)).toMatchObject({ name: 'kubb-build', version: '0.0.0' })
    expect(fetchMock).not.toHaveBeenCalled()

    await build.publish()

    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(await build.generate()).toBe(generated)
    expect(Buffer.from(await (body.get('tarball') as Blob).arrayBuffer()).equals(tarball)).toBe(true)
  })

  it('refuses a plaintext Studio URL when the build is created', () => {
    expect(() => createBuild({ ...options, studioUrl: 'http://studio.example.com', configs: [] })).toThrow('Refusing to reach Kubb Studio')
  })
})
