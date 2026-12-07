import { stripVTControlCharacters } from 'node:util'
import { Diagnostics } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublishedSnapshot } from '@kubb/studio/protocol'
import type { SnapshotOptions } from './run.ts'

vi.mock('../../config.ts', () => ({
  loadConfigs: vi.fn().mockResolvedValue({
    configPath: '/project/kubb.config.ts',
    configs: [{ name: 'test', input: 'spec.yaml', output: { path: './gen' }, plugins: [] }],
  }),
}))
vi.mock('./ci.ts', () => ({
  detectCi: vi.fn(() => ({ id: 'gh:123:42', name: 'acme/api#42', commit: 'c4d7e10aa' })),
}))
// No package.json anywhere: proves --name/--package-version overrides skip the filesystem lookup entirely,
// and that omitting either still falls back to it.
vi.mock('@internals/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@internals/utils')>()),
  read: vi.fn().mockRejectedValue(new Error('ENOENT')),
}))
vi.mock('@kubb/studio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@kubb/studio')>()),
  createSnapshot: vi.fn(),
}))

const { createSnapshot } = await import('@kubb/studio')
const { detectCi } = await import('./ci.ts')
const { formatBranchChanges, formatChanges, snapshot } = await import('./snapshot.ts')

const published: PublishedSnapshot = {
  id: 'snap-1',
  name: '@acme/api',
  version: '1.0.0',
  integrity: 'sha512-abc',
  runner: { id: 'runner-1', name: 'acme/api#42', slug: 'brave-otter' },
  url: '/packages/brave-otter/%40acme%2Fapi.tgz',
  snapshotIdUrl: '/packages/snap-1/snapshot.tgz',
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2026-01-08T00:00:00.000Z',
  changes: {
    base: { id: 'snap-0', version: '1.0.0', commit: '9f3e2a1bb', createdAt: '2026-01-01T00:00:00.000Z' },
    added: ['models/PetStatus.ts'],
    changed: ['models/Pet.ts'],
    removed: [],
  },
}
const branchChanges = { base: null, added: [], changed: [], removed: [], baseFound: true }

function baseOptions(overrides: Partial<SnapshotOptions> = {}): SnapshotOptions {
  return {
    studioUrl: 'http://localhost:3000',
    name: '@acme/api',
    packageVersion: '1.0.0',
    ...overrides,
  }
}

function printedJson() {
  return JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as Record<string, unknown>
}

const printedDiagnostics = () => printedJson().diagnostics as Array<{ code: string; message: string }>

beforeEach(() => {
  vi.mocked(createSnapshot).mockResolvedValue(published)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.KUBB_TOKEN = 'ci-token'
})

afterEach(() => {
  delete process.env.KUBB_TOKEN
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('snapshot', () => {
  it('publishes under the detected CI identity, with the CI key and commit', async () => {
    await snapshot(baseOptions())

    expect(vi.mocked(createSnapshot)).toHaveBeenCalledWith(
      expect.objectContaining({
        studioUrl: 'http://localhost:3000',
        apiKey: 'ci-token',
        id: 'gh:123:42',
        name: 'acme/api#42',
        packageName: '@acme/api',
        version: '1.0.0',
        commit: 'c4d7e10aa',
        baseId: undefined,
      }),
    )
  })

  it('prints one JSON line with absolute URLs, the runner page and the changes', async () => {
    await snapshot(baseOptions({ json: true }))

    expect(vi.mocked(console.log)).toHaveBeenCalledOnce()
    expect(printedJson()).toMatchObject({
      url: 'http://localhost:3000/packages/brave-otter/%40acme%2Fapi.tgz',
      snapshotIdUrl: 'http://localhost:3000/packages/snap-1/snapshot.tgz',
      runnerUrl: 'http://localhost:3000/runners/brave-otter',
      changes: published.changes,
    })
  })

  it('prints the diagnostics as one JSON line when a --json run fails, then fails', async () => {
    vi.mocked(createSnapshot).mockImplementationOnce(async ({ hooks }) => {
      await hooks?.callHook('kubb:diagnostic', {
        diagnostic: { code: 'KUBB_INVALID_SPEC', severity: 'warning', message: 'Missing $ref pointer.' },
      } as never)
      throw new Diagnostics.Error({
        code: Diagnostics.code.refNotFound,
        severity: 'error',
        message: 'Could not find a definition for #/components/schemas/Missing.',
      })
    })

    await expect(snapshot(baseOptions({ json: true }))).rejects.toThrow('Could not find a definition')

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
    vi.mocked(createSnapshot).mockImplementationOnce(async ({ hooks }) => {
      await hooks?.callHook('kubb:diagnostic', {
        diagnostic: { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition for #/components/schemas/Missing.' },
      } as never)
      await hooks?.callHook('kubb:error', { error: new Error('plugin-ts crashed') })
      throw new Error('Generation failed: 1 error: Could not find a definition for #/components/schemas/Missing.')
    })

    await expect(snapshot(baseOptions({ json: true }))).rejects.toThrow('Generation failed')

    expect(printedDiagnostics().map((diagnostic) => [diagnostic.code, diagnostic.message])).toStrictEqual([
      ['KUBB_REF_NOT_FOUND', 'Could not find a definition for #/components/schemas/Missing.'],
      ['KUBB_UNKNOWN', 'plugin-ts crashed'],
    ])
  })

  it('lists each error of an AggregateError on its own', async () => {
    vi.mocked(createSnapshot).mockRejectedValueOnce(new AggregateError([new Error('first config failed'), new Error('second config failed')], 'two failed'))

    await expect(snapshot(baseOptions({ json: true }))).rejects.toThrow('two failed')

    expect(printedDiagnostics().map((diagnostic) => diagnostic.message)).toStrictEqual(['first config failed', 'second config failed'])
  })

  it('prints the failure as JSON when a --json run fails before it generates, as without KUBB_TOKEN', async () => {
    delete process.env.KUBB_TOKEN

    await expect(snapshot(baseOptions({ json: true }))).rejects.toThrow('KUBB_TOKEN')

    expect(printedJson()).toStrictEqual({ status: 'failed', diagnostics: [expect.objectContaining({ code: 'KUBB_INVALID_ARGUMENT' })] })
    expect(createSnapshot).not.toHaveBeenCalled()
  })

  it("compares with the base branch's runner, and labels those changes with the branch", async () => {
    vi.mocked(detectCi).mockReturnValueOnce({ id: 'gh:123:42', name: 'acme/api#42', base: { branch: 'main', id: 'gh:123:refs/heads/main' } })
    vi.mocked(createSnapshot).mockResolvedValue({ ...published, branchChanges })

    await snapshot(baseOptions({ json: true }))

    expect(vi.mocked(createSnapshot)).toHaveBeenCalledWith(expect.objectContaining({ baseId: 'gh:123:refs/heads/main' }))
    expect(printedJson().branchChanges).toStrictEqual({ ...branchChanges, branch: 'main' })
  })

  it('compares with the runner --base-id names on any CI, labeled with that id', async () => {
    vi.mocked(createSnapshot).mockResolvedValue({ ...published, branchChanges })

    await snapshot(baseOptions({ json: true, id: 'jenkins:api:pr-12', baseId: 'jenkins:api:main' }))

    expect(vi.mocked(createSnapshot)).toHaveBeenCalledWith(expect.objectContaining({ id: 'jenkins:api:pr-12', baseId: 'jenkins:api:main' }))
    expect(printedJson().branchChanges).toStrictEqual({ ...branchChanges, branch: 'jenkins:api:main' })
  })

  it('drops the detected base for a custom --id, and any base that names the run itself', async () => {
    const detected = { id: 'gh:123:42', name: 'acme/api#42', base: { branch: 'main', id: 'gh:123:refs/heads/main' } }
    vi.mocked(detectCi).mockReturnValueOnce(detected).mockReturnValueOnce(detected)

    await snapshot(baseOptions({ id: 'custom:pr-42' }))
    await snapshot(baseOptions({ id: 'custom:main', baseId: 'custom:main' }))

    expect(vi.mocked(createSnapshot).mock.calls.map(([options]) => options.baseId)).toStrictEqual([undefined, undefined])
  })

  it('passes on the repository and the pull request of the run, with a custom --id too', async () => {
    const detected = { id: 'gh:123:42', name: 'acme/api#42', repository: 'acme/api', pullRequestNumber: 42 }
    vi.mocked(detectCi).mockReturnValueOnce(detected).mockReturnValueOnce(detected)

    await snapshot(baseOptions())
    await snapshot(baseOptions({ id: 'custom:pr-42' }))

    expect(vi.mocked(createSnapshot).mock.calls.map(([options]) => [options.id, options.repository, options.pullRequestNumber])).toStrictEqual([
      ['gh:123:42', 'acme/api', 42],
      ['custom:pr-42', 'acme/api', 42],
    ])
  })

  it('logs the run to stderr in JSON mode', async () => {
    await snapshot(baseOptions({ json: true }))

    expect(vi.mocked(console.error).mock.calls.map(([line]) => String(line))).toStrictEqual([
      '✓ Packed @acme/api@1.0.0',
      '✓ Published snapshot snap-1 for acme/api#42@c4d7e10',
    ])
  })

  it('prints the Studio page, the diff and the install command, and numbers the snapshot when Studio sends them', async () => {
    vi.mocked(createSnapshot).mockResolvedValue({
      ...published,
      number: 182,
      webUrl: '/kubb-labs/petstore/182',
      changes: { ...published.changes!, base: { ...published.changes!.base!, number: 181 } },
    })

    await snapshot(baseOptions())

    const output = stripVTControlCharacters(
      vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n'),
    )
    expect(output).toContain('✓ Published snapshot #182 for acme/api#42@c4d7e10')
    expect(output).toContain('  View    http://localhost:3000/kubb-labs/petstore/182')
    expect(output).toContain('  Diff    1 added · 1 modified  vs #181')
    expect(output).toContain('  Use     npm i http://localhost:3000/packages/brave-otter/%40acme%2Fapi.tgz')
  })

  it('reports a failed publish and passes its error on', async () => {
    vi.mocked(createSnapshot).mockRejectedValue(new Error('Kubb Studio refused the snapshot (status 402): Snapshot limit reached.'))

    await expect(snapshot(baseOptions())).rejects.toThrow('Snapshot limit reached')
    expect(vi.mocked(console.log)).toHaveBeenCalledWith('✖ Snapshot failed')
  })

  it('rejects before generating when no token comes from --token or KUBB_TOKEN', async () => {
    delete process.env.KUBB_TOKEN

    await expect(snapshot(baseOptions())).rejects.toThrow('KUBB_TOKEN')
    expect(createSnapshot).not.toHaveBeenCalled()
  })

  it('falls back to KUBB_TOKEN when --token is empty', async () => {
    await snapshot(baseOptions({ token: '' }))

    expect(vi.mocked(createSnapshot)).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'ci-token' }))
  })

  it('warns on stderr that --token is deprecated, and still publishes with it', async () => {
    delete process.env.KUBB_TOKEN

    await snapshot(baseOptions({ token: 'flag-token', json: true }))

    expect(vi.mocked(createSnapshot)).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'flag-token' }))
    expect(vi.mocked(console.error)).toHaveBeenCalledWith(expect.stringContaining('--token is deprecated'))
    expect(vi.mocked(console.log).mock.calls).toHaveLength(1)
  })

  it('falls back to package.json when only one of --name or --package-version is given, and fails when none exists', async () => {
    await expect(snapshot(baseOptions({ name: '@acme/override', packageVersion: undefined }))).rejects.toMatchObject({
      message: expect.stringContaining('No package.json'),
      diagnostic: { help: expect.stringContaining('`--name` and `--package-version`') },
    })
  })
})

describe('formatChanges', () => {
  const base = { id: 'snap-0', version: '1.0.0', commit: '9f3e2a1bbccdd', createdAt: '2026-01-01T00:00:00.000Z' }

  it.each([
    {
      changes: { base, added: ['a.ts', 'b.ts'], changed: ['c.ts'], removed: ['d.ts'] },
      expected: '2 added · 1 modified · 1 deleted  vs 9f3e2a1',
      label: 'counts each kind since the short commit of the previous snapshot',
    },
    {
      changes: { base: { ...base, commit: undefined }, added: [], changed: ['c.ts'], removed: [] },
      expected: '1 modified  vs 2026-01-01T00:00:00.000Z',
      label: 'falls back to the date when the previous snapshot has no commit',
    },
    { changes: { base: null, added: ['a.ts'], changed: [], removed: [] }, expected: 'First snapshot', label: 'names a first snapshot' },
  ])('$label', ({ changes, expected }) => {
    expect(formatChanges(changes)).toBe(expected)
  })
})

describe('formatBranchChanges', () => {
  const base = { id: 'snap-main', version: '1.0.0', commit: 'a1b2c3d4e', createdAt: '2026-01-01T00:00:00.000Z' }

  it.each([
    {
      changes: { branch: 'main', base, added: ['a.ts'], changed: [], removed: ['b.ts'], baseFound: true },
      expected: '1 added · 1 deleted  vs main',
      label: 'counts each kind against the branch',
    },
    {
      changes: { branch: 'main', base: null, added: [], changed: [], removed: [], baseFound: false },
      expected: 'No snapshot of main to compare with',
      label: 'says so when no CI runner is registered for the branch yet',
    },
    {
      changes: { branch: 'main', base: null, added: [], changed: [], removed: [], baseFound: true },
      expected: 'No snapshot of main for this package yet',
      label: 'says so when the branch has a runner but no snapshot of this package yet',
    },
  ])('$label', ({ changes, expected }) => {
    expect(formatBranchChanges(changes)).toBe(expected)
  })
})
