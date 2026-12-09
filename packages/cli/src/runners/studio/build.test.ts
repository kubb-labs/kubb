import { stripVTControlCharacters } from 'node:util'
import { Diagnostics } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublishedBuild } from '@kubb/build'
import type { BuildOptions } from './run.ts'

vi.mock('../../config.ts', () => ({
  loadConfigs: vi.fn().mockResolvedValue({
    configPath: '/project/kubb.config.ts',
    configs: [{ name: 'test', input: 'spec.yaml', output: { path: './gen' }, plugins: [] }],
  }),
}))
vi.mock('./ci.ts', () => ({
  detectCi: vi.fn(() => ({ id: 'gh:123:42', name: 'acme/api#42', commit: 'c4d7e10aa' })),
}))
// No package.json anywhere, unless a test answers one.
vi.mock('@internals/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@internals/utils')>()),
  read: vi.fn().mockRejectedValue(new Error('ENOENT')),
}))
vi.mock('./credentials.ts', () => ({
  getProjectRoot: vi.fn(() => '/project'),
  readCredentials: vi.fn(async () => null),
}))
const { publishBuild } = vi.hoisted(() => ({ publishBuild: vi.fn<(typeof import('@kubb/build'))['build']>() }))
vi.mock('./loadBuild.ts', () => ({ loadBuild: vi.fn(async () => ({ build: publishBuild })) }))

const { detectCi } = await import('./ci.ts')
const { readCredentials } = await import('./credentials.ts')
const { read } = await import('@internals/utils')
const { formatBranchChanges, formatChanges, build } = await import('./build.ts')

const published: PublishedBuild = {
  id: 'build-1',
  name: '@acme/api',
  version: '1.0.0',
  integrity: 'sha512-abc',
  runner: { id: 'runner-1', name: 'acme/api#42', slug: 'brave-otter' },
  url: '/packages/brave-otter/%40acme%2Fapi.tgz',
  buildIdUrl: '/packages/build-1/build.tgz',
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2026-01-08T00:00:00.000Z',
  changes: {
    base: { id: 'build-0', version: '1.0.0', commit: '9f3e2a1bb', createdAt: '2026-01-01T00:00:00.000Z' },
    added: ['models/PetStatus.ts'],
    modified: ['models/Pet.ts'],
    deleted: [],
  },
}
const branchChanges = { base: null, added: [], modified: [], deleted: [], baseFound: true }

function baseOptions(overrides: Partial<BuildOptions> = {}): BuildOptions {
  return {
    studioUrl: 'http://localhost:3000',
    ...overrides,
  }
}

function printedJson() {
  return JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as Record<string, unknown>
}

const printedDiagnostics = () => printedJson().diagnostics as Array<{ code: string; message: string }>

beforeEach(() => {
  vi.mocked(publishBuild).mockResolvedValue(published)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.KUBB_TOKEN = 'ci-token'
})

afterEach(() => {
  delete process.env.KUBB_TOKEN
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('build', () => {
  it('publishes under the detected CI identity, with the CI key and commit, and sends no package name', async () => {
    await build(baseOptions({ packageVersion: '1.0.0' }))

    const [options] = vi.mocked(publishBuild).mock.calls[0]!
    expect(options).toMatchObject({
      studioUrl: 'http://localhost:3000',
      apiKey: 'ci-token',
      id: 'gh:123:42',
      name: 'acme/api#42',
      version: '1.0.0',
      commit: 'c4d7e10aa',
      baseId: undefined,
    })
    expect(options).not.toHaveProperty('packageName')
  })

  it('sends --package-version over --bump, --bump over the package.json version, and that over nothing', async () => {
    vi.mocked(read).mockResolvedValue(JSON.stringify({ name: '@acme/ignored', version: '1.2.0' }))

    await build(baseOptions({ packageVersion: '2.0.0-beta.1', bump: 'major' }))
    await build(baseOptions({ bump: 'minor' }))
    await build(baseOptions())
    vi.mocked(read).mockResolvedValue(JSON.stringify({ name: '@acme/api' }))
    await build(baseOptions())

    expect(vi.mocked(publishBuild).mock.calls.map(([{ version, bump, packageJsonVersion }]) => ({ version, bump, packageJsonVersion }))).toStrictEqual([
      { version: '2.0.0-beta.1', bump: undefined, packageJsonVersion: undefined },
      { version: undefined, bump: 'minor', packageJsonVersion: undefined },
      { version: undefined, bump: undefined, packageJsonVersion: '1.2.0' },
      { version: undefined, bump: undefined, packageJsonVersion: undefined },
    ])
  })

  it('publishes outside CI with the token of the runner this project paired as', async () => {
    delete process.env.KUBB_TOKEN
    vi.mocked(detectCi).mockReturnValueOnce(null)
    vi.mocked(readCredentials).mockResolvedValueOnce({ studioUrl: 'http://localhost:3000', token: 'runner-token', runnerId: 'r-1', runnerSlug: 'laptop' })

    await build(baseOptions())

    const [options] = vi.mocked(publishBuild).mock.calls[0]!
    expect(options).toMatchObject({
      runnerToken: 'runner-token',
      id: expect.stringMatching(/^local:[0-9a-f]{32}$/),
      name: expect.stringContaining('(project)'),
    })
    expect(options).not.toHaveProperty('apiKey')
    expect(options.baseId).toBeUndefined()
  })

  it('publishes outside CI with KUBB_TOKEN under a local identity', async () => {
    vi.mocked(detectCi).mockReturnValueOnce(null)

    await build(baseOptions())

    expect(vi.mocked(publishBuild)).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'ci-token', id: expect.stringMatching(/^local:/) }))
    expect(readCredentials).not.toHaveBeenCalled()
  })

  it('fails outside CI without KUBB_TOKEN when the project is not paired with this Studio', async () => {
    delete process.env.KUBB_TOKEN
    vi.mocked(detectCi).mockReturnValueOnce(null).mockReturnValueOnce(null)
    vi.mocked(readCredentials).mockResolvedValueOnce({ studioUrl: 'https://kubb.studio', token: 'runner-token', runnerId: 'r-1', runnerSlug: 'laptop' })

    await expect(build(baseOptions())).rejects.toMatchObject({
      message: expect.stringContaining('not paired'),
      diagnostic: { help: expect.stringContaining('kubb studio') },
    })
    await expect(build(baseOptions())).rejects.toThrow('not paired')
    expect(publishBuild).not.toHaveBeenCalled()
  })

  it('prints one JSON line with absolute URLs, the runner page and the changes', async () => {
    await build(baseOptions({ json: true }))

    expect(vi.mocked(console.log)).toHaveBeenCalledOnce()
    expect(printedJson()).toMatchObject({
      url: 'http://localhost:3000/packages/brave-otter/%40acme%2Fapi.tgz',
      buildIdUrl: 'http://localhost:3000/packages/build-1/build.tgz',
      runnerUrl: 'http://localhost:3000/runners/brave-otter',
      changes: published.changes,
    })
  })

  it('prints the diagnostics as one JSON line when a --json run fails, then fails', async () => {
    vi.mocked(publishBuild).mockImplementationOnce(async ({ hooks }) => {
      await hooks?.callHook('kubb:diagnostic', {
        diagnostic: { code: 'KUBB_INVALID_SPEC', severity: 'warning', message: 'Missing $ref pointer.' },
      } as never)
      throw new Diagnostics.Error({
        code: Diagnostics.code.refNotFound,
        severity: 'error',
        message: 'Could not find a definition for #/components/schemas/Missing.',
      })
    })

    await expect(build(baseOptions({ json: true }))).rejects.toThrow('Could not find a definition')

    expect(printedJson()).toStrictEqual({
      status: 'failed',
      diagnostics: [
        expect.objectContaining({ code: 'KUBB_INVALID_SPEC', severity: 'warning' }),
        expect.objectContaining({
          code: 'KUBB_REF_NOT_FOUND',
          severity: 'error',
          title: 'Reference not found',
          docsUrl: expect.stringContaining('#kubb-ref-not-found'),
        }),
      ],
    })
  })

  it('leaves out the error that only restates the reported ones, and adds an uncoded problem from kubb:error once', async () => {
    vi.mocked(publishBuild).mockImplementationOnce(async ({ hooks }) => {
      await hooks?.callHook('kubb:diagnostic', {
        diagnostic: { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition for #/components/schemas/Missing.' },
      } as never)
      await hooks?.callHook('kubb:error', { error: new Error('plugin-ts crashed') })
      throw new Error('Generation failed: 1 error: Could not find a definition for #/components/schemas/Missing.')
    })

    await expect(build(baseOptions({ json: true }))).rejects.toThrow('Generation failed')

    expect(printedDiagnostics().map((diagnostic) => [diagnostic.code, diagnostic.message])).toStrictEqual([
      ['KUBB_REF_NOT_FOUND', 'Could not find a definition for #/components/schemas/Missing.'],
      ['KUBB_UNKNOWN', 'plugin-ts crashed'],
    ])
  })

  it('lists each error of an AggregateError on its own', async () => {
    vi.mocked(publishBuild).mockRejectedValueOnce(new AggregateError([new Error('first config failed'), new Error('second config failed')], 'two failed'))

    await expect(build(baseOptions({ json: true }))).rejects.toThrow('two failed')

    expect(printedDiagnostics().map((diagnostic) => diagnostic.message)).toStrictEqual(['first config failed', 'second config failed'])
  })

  it('prints the failure as JSON when a --json run fails before it generates, as without KUBB_TOKEN', async () => {
    delete process.env.KUBB_TOKEN

    await expect(build(baseOptions({ json: true }))).rejects.toThrow('KUBB_TOKEN')

    expect(printedJson()).toStrictEqual({ status: 'failed', diagnostics: [expect.objectContaining({ code: 'KUBB_INVALID_ARGUMENT' })] })
    expect(publishBuild).not.toHaveBeenCalled()
  })

  it("compares with the base branch's runner, and labels those changes with the branch", async () => {
    vi.mocked(detectCi).mockReturnValueOnce({ id: 'gh:123:42', name: 'acme/api#42', base: { branch: 'main', id: 'gh:123:refs/heads/main' } })
    vi.mocked(publishBuild).mockResolvedValue({ ...published, branchChanges })

    await build(baseOptions({ json: true }))

    expect(vi.mocked(publishBuild)).toHaveBeenCalledWith(expect.objectContaining({ baseId: 'gh:123:refs/heads/main' }))
    expect(printedJson().branchChanges).toStrictEqual({ ...branchChanges, branch: 'main' })
  })

  it('compares with the runner --base-id names on any CI, labeled with that id', async () => {
    vi.mocked(publishBuild).mockResolvedValue({ ...published, branchChanges })

    await build(baseOptions({ json: true, id: 'jenkins:api:pr-12', baseId: 'jenkins:api:main' }))

    expect(vi.mocked(publishBuild)).toHaveBeenCalledWith(expect.objectContaining({ id: 'jenkins:api:pr-12', baseId: 'jenkins:api:main' }))
    expect(printedJson().branchChanges).toStrictEqual({ ...branchChanges, branch: 'jenkins:api:main' })
  })

  it('drops the detected base for a custom --id, and any base that names the run itself', async () => {
    const detected = { id: 'gh:123:42', name: 'acme/api#42', base: { branch: 'main', id: 'gh:123:refs/heads/main' } }
    vi.mocked(detectCi).mockReturnValueOnce(detected).mockReturnValueOnce(detected)

    await build(baseOptions({ id: 'custom:pr-42' }))
    await build(baseOptions({ id: 'custom:main', baseId: 'custom:main' }))

    expect(vi.mocked(publishBuild).mock.calls.map(([options]) => options.baseId)).toStrictEqual([undefined, undefined])
  })

  it('passes on the repository and the pull request of the run, with a custom --id too', async () => {
    const detected = { id: 'gh:123:42', name: 'acme/api#42', repository: 'acme/api', pullRequestNumber: 42 }
    vi.mocked(detectCi).mockReturnValueOnce(detected).mockReturnValueOnce(detected)

    await build(baseOptions())
    await build(baseOptions({ id: 'custom:pr-42' }))

    expect(vi.mocked(publishBuild).mock.calls.map(([options]) => [options.id, options.repository, options.pullRequestNumber])).toStrictEqual([
      ['gh:123:42', 'acme/api', 42],
      ['custom:pr-42', 'acme/api', 42],
    ])
  })

  it('logs the run to stderr in JSON mode', async () => {
    await build(baseOptions({ json: true }))

    expect(vi.mocked(console.error).mock.calls.map(([line]) => String(line))).toStrictEqual([
      '✓ Packed @acme/api@1.0.0',
      '✓ Published build build-1 for acme/api#42@c4d7e10',
    ])
  })

  it('prints the Studio page, the diff and the install command, and numbers the build when Studio sends them', async () => {
    vi.mocked(publishBuild).mockResolvedValue({
      ...published,
      number: 182,
      webUrl: '/kubb-labs/petstore/182',
      changes: { ...published.changes!, base: { ...published.changes!.base!, number: 181 } },
    })

    await build(baseOptions())

    const output = stripVTControlCharacters(
      vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n'),
    )
    expect(output).toContain('✓ Published build #182 for acme/api#42@c4d7e10')
    expect(output).toContain('  View    http://localhost:3000/kubb-labs/petstore/182')
    expect(output).toContain('  Diff    1 added · 1 modified  vs #181')
    expect(output).toContain('  Use     npm i http://localhost:3000/packages/brave-otter/%40acme%2Fapi.tgz')
  })

  it('reports a failed publish and passes its error on', async () => {
    vi.mocked(publishBuild).mockRejectedValue(new Error('Kubb Studio refused the build (status 402): Build limit reached.'))

    await expect(build(baseOptions())).rejects.toThrow('Build limit reached')
    expect(vi.mocked(console.log)).toHaveBeenCalledWith('✖ Build failed')
  })

  it('rejects in CI before generating when KUBB_TOKEN is not set, without reading a pairing', async () => {
    delete process.env.KUBB_TOKEN

    await expect(build(baseOptions())).rejects.toThrow('KUBB_TOKEN')
    expect(publishBuild).not.toHaveBeenCalled()
    expect(readCredentials).not.toHaveBeenCalled()
  })

  it("fails with Studio's message when it refuses the version", async () => {
    vi.mocked(publishBuild).mockRejectedValue(
      new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: 'Kubb Studio refused the build (status 400): This project uses date versions, which Studio picks itself. Leave out bump.',
      }),
    )

    await expect(build(baseOptions({ bump: 'minor' }))).rejects.toThrow('This project uses date versions')
  })
})

describe('formatChanges', () => {
  const base = { id: 'build-0', version: '1.0.0', commit: '9f3e2a1bbccdd', createdAt: '2026-01-01T00:00:00.000Z' }

  it.each([
    {
      changes: { base, added: ['a.ts', 'b.ts'], modified: ['c.ts'], deleted: ['d.ts'] },
      expected: '2 added · 1 modified · 1 deleted  vs 9f3e2a1',
      label: 'counts each kind since the short commit of the previous build',
    },
    {
      changes: { base: { ...base, commit: undefined }, added: [], modified: ['c.ts'], deleted: [] },
      expected: '1 modified  vs 2026-01-01T00:00:00.000Z',
      label: 'falls back to the date when the previous build has no commit',
    },
    { changes: { base: null, added: ['a.ts'], modified: [], deleted: [] }, expected: 'First build', label: 'names a first build' },
  ])('$label', ({ changes, expected }) => {
    expect(formatChanges(changes)).toBe(expected)
  })
})

describe('formatBranchChanges', () => {
  const base = { id: 'build-main', version: '1.0.0', commit: 'a1b2c3d4e', createdAt: '2026-01-01T00:00:00.000Z' }

  it.each([
    {
      changes: { branch: 'main', base, added: ['a.ts'], modified: [], deleted: ['b.ts'], baseFound: true },
      expected: '1 added · 1 deleted  vs main',
      label: 'counts each kind against the branch',
    },
    {
      changes: { branch: 'main', base: null, added: [], modified: [], deleted: [], baseFound: false },
      expected: 'No build of main to compare with',
      label: 'says so when no CI runner is registered for the branch yet',
    },
    {
      changes: { branch: 'main', base: null, added: [], modified: [], deleted: [], baseFound: true },
      expected: 'No build of main for this package yet',
      label: 'says so when the branch has a runner but no build of this package yet',
    },
  ])('$label', ({ changes, expected }) => {
    expect(formatBranchChanges(changes)).toBe(expected)
  })
})
