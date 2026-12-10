import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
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
vi.mock('@internals/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@internals/utils')>()),
  read: vi.fn(),
}))
const { publishBuild, publishWithBuild, installed } = vi.hoisted(() => ({
  publishBuild: vi.fn<(options: import('@kubb/build').BuildOptions) => Promise<import('@kubb/build').PublishedBuild>>(),
  publishWithBuild:
    vi.fn<(options: import('@kubb/build').BuildOptions, push: import('@kubb/build').PushBuild) => Promise<import('@kubb/build').PublishedBuild>>(),
  // An @kubb/build older than the CLI has no publishWith.
  installed: { publishWith: true },
}))
vi.mock('./loadBuild.ts', () => ({
  loadBuild: vi.fn(async () => ({
    createBuild: (options: import('@kubb/build').BuildOptions) => ({
      publish: () => publishBuild(options),
      ...(installed.publishWith ? { publishWith: (push: import('@kubb/build').PushBuild) => publishWithBuild(options, push) } : {}),
    }),
  })),
}))

const { detectCi } = await import('./ci.ts')
const { read } = await import('@internals/utils')
const { loadConfigs } = await import('../../config.ts')
const { formatBranchChanges, formatChanges, build } = await import('./build.ts')

const published: PublishedBuild = {
  id: 'build-1',
  name: '@acme/api',
  version: '1.0.0',
  integrity: 'sha512-abc',
  runner: { id: 'runner-1', name: 'acme/api#42', slug: 'brave-otter' },
  url: '/packages/@acme/api.tgz',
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

/** Answers `read` with the package.json files by path, and ENOENT for any other. */
function packageJsons(files: Record<string, object | string | undefined>) {
  vi.mocked(read).mockImplementation(async (path) => {
    const file = files[path]
    if (file === undefined) throw new Error('ENOENT')
    return typeof file === 'string' ? file : JSON.stringify(file)
  })
}

const sentVersion = () => {
  const [{ version, bump, packageJsonVersion }] = vi.mocked(publishBuild).mock.calls[0]!
  return { version, bump, packageJsonVersion }
}

beforeEach(() => {
  vi.mocked(publishBuild).mockResolvedValue(published)
  // No package.json anywhere, unless a test answers one.
  packageJsons({})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.KUBB_TOKEN = 'ci-token'
})

afterEach(() => {
  installed.publishWith = true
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

  it.each([
    {
      label: '--package-version over --bump',
      options: { packageVersion: '2.0.0-beta.1', bump: 'major' as const },
      packageJson: { version: '1.2.0' },
      expected: { version: '2.0.0-beta.1', bump: undefined, packageJsonVersion: undefined },
    },
    {
      label: '--bump over the package.json version',
      options: { bump: 'minor' as const },
      packageJson: { version: '1.2.0' },
      expected: { version: undefined, bump: 'minor', packageJsonVersion: undefined },
    },
    {
      label: 'the package.json version without a flag',
      options: {},
      packageJson: { name: '@acme/ignored', version: '1.2.0' },
      expected: { version: undefined, bump: undefined, packageJsonVersion: '1.2.0' },
    },
    {
      label: 'nothing without a flag or a package.json version',
      options: {},
      packageJson: { name: '@acme/api' },
      expected: { version: undefined, bump: undefined, packageJsonVersion: undefined },
    },
  ])('sends $label', async ({ options, packageJson, expected }) => {
    packageJsons({ '/project/package.json': packageJson })

    await build(baseOptions(options))

    expect(sentVersion()).toStrictEqual(expected)
  })

  it.each([
    {
      label: 'stops at the nearest package.json, even without a version',
      files: { '/project/package.json': { name: '@acme/api' }, '/package.json': { version: '9.0.0' } },
      expected: undefined,
    },
    { label: 'walks up to the parent when only it has a package.json', files: { '/package.json': { version: '3.1.0' } }, expected: '3.1.0' },
  ])('reads the package.json version from the config folder up: $label', async ({ files, expected }) => {
    packageJsons(files)

    await build(baseOptions())

    expect(sentVersion().packageJsonVersion).toBe(expected)
  })

  it('reads the package.json above a config in .config/, wherever the command runs', async () => {
    vi.mocked(loadConfigs).mockResolvedValueOnce({ configPath: '/project/.config/kubb.config.ts', configs: [{ name: 'test' }] } as never)
    packageJsons({ '/project/package.json': { version: '1.4.0' }, '/elsewhere/package.json': { version: '0.0.1' } })
    vi.spyOn(process, 'cwd').mockReturnValue('/elsewhere')

    await build(baseOptions())

    expect(sentVersion().packageJsonVersion).toBe('1.4.0')
  })

  it('fails naming the package.json when it is not valid JSON', async () => {
    packageJsons({ '/project/package.json': '{ "version": ' })

    await expect(build(baseOptions())).rejects.toMatchObject({ message: '/project/package.json is not valid JSON' })
    expect(publishBuild).not.toHaveBeenCalled()
  })

  it('publishes outside CI with KUBB_TOKEN under a local identity', async () => {
    vi.mocked(detectCi).mockReturnValueOnce(null)

    await build(baseOptions())

    const [options] = vi.mocked(publishBuild).mock.calls[0]!
    expect(options).toMatchObject({ apiKey: 'ci-token', id: expect.stringMatching(/^local:[0-9a-f]{32}$/), name: expect.stringContaining('(project)') })
    expect(options.baseId).toBeUndefined()
  })

  it('names a local run after the machine and the config folder, the same wherever the command runs', async () => {
    vi.mocked(detectCi).mockReturnValueOnce(null).mockReturnValueOnce(null)

    await build(baseOptions())
    vi.spyOn(process, 'cwd').mockReturnValue('/elsewhere')
    await build(baseOptions())

    const [first, second] = vi.mocked(publishBuild).mock.calls.map(([options]) => options)
    expect(second!.id).toBe(first!.id)
    expect(first!.name).toBe(`${hostname()} (project)`)
  })

  it('publishes outside CI under --id, named after it', async () => {
    vi.mocked(detectCi).mockReturnValueOnce(null)

    await build(baseOptions({ id: 'custom:laptop' }))

    const [options] = vi.mocked(publishBuild).mock.calls[0]!
    expect(options).toMatchObject({ id: 'custom:laptop', name: 'custom:laptop', commit: undefined, baseId: undefined })
  })

  it('fails outside CI without KUBB_TOKEN, asking for a project token', async () => {
    delete process.env.KUBB_TOKEN
    vi.mocked(detectCi).mockReturnValueOnce(null)

    await expect(build(baseOptions())).rejects.toMatchObject({
      message: expect.stringContaining('KUBB_TOKEN'),
      diagnostic: { help: expect.stringContaining('Settings › Integrations') },
    })
    expect(publishBuild).not.toHaveBeenCalled()
  })

  it('prints one JSON line with absolute URLs, the runner page and the changes', async () => {
    await build(baseOptions({ json: true }))

    expect(vi.mocked(console.log)).toHaveBeenCalledOnce()
    expect(printedJson()).toMatchObject({
      url: 'http://localhost:3000/packages/@acme/api.tgz',
      versionUrl: 'http://localhost:3000/packages/@acme/api/-/api-1.0.0.tgz',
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
    expect(output).toContain('  Use     npm i http://localhost:3000/packages/@acme/api/-/api-1.0.0.tgz')
    expect(output).toContain('  Latest  npm i http://localhost:3000/packages/@acme/api.tgz')
  })

  it.each([
    ['a version', { version: null }, 'http://localhost:3000/packages/@acme/api.tgz'],
    // Studio answers the build id URL for a build without a name.
    ['a name', { name: null, url: '/packages/build-1/build.tgz' }, 'http://localhost:3000/packages/build-1/build.tgz'],
  ])('prints one install command and no version URL for a build without %s', async (_, change, url) => {
    vi.mocked(publishBuild).mockResolvedValue({ ...published, ...change })

    await build(baseOptions())

    const output = stripVTControlCharacters(
      vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n'),
    )
    expect(output).toContain(`  Use     npm i ${url}`)
    expect(output).not.toContain('Latest')

    vi.mocked(console.log).mockClear()
    await build(baseOptions({ json: true }))

    expect(printedJson()).not.toHaveProperty('versionUrl')
  })

  it('prints one install command for a preview, whose url is its version URL', async () => {
    vi.mocked(publishBuild).mockResolvedValue({ ...published, url: '/packages/@acme/api/-/api-1.0.0.tgz' })

    await build(baseOptions())

    const output = stripVTControlCharacters(
      vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n'),
    )
    expect(output).toContain('  Use     npm i http://localhost:3000/packages/@acme/api/-/api-1.0.0.tgz')
    expect(output).not.toContain('Latest')
  })

  it.each([
    ['an unscoped name', { name: 'api' }, 'http://localhost:3000/packages/api/-/api-1.0.0.tgz'],
    ['a prerelease with build metadata', { version: '1.2.0-beta.1+sha.abc' }, 'http://localhost:3000/packages/@acme/api/-/api-1.2.0-beta.1+sha.abc.tgz'],
  ])('builds the version URL for %s', async (_, change, versionUrl) => {
    vi.mocked(publishBuild).mockResolvedValue({ ...published, ...change })

    await build(baseOptions({ json: true }))

    expect(printedJson()).toMatchObject({ versionUrl })
  })

  it('reports a failed publish and passes its error on', async () => {
    vi.mocked(publishBuild).mockRejectedValue(new Error('Kubb Studio refused the build (status 402): Build limit reached.'))

    await expect(build(baseOptions())).rejects.toThrow('Build limit reached')
    expect(vi.mocked(console.log)).toHaveBeenCalledWith('✖ Build failed')
  })

  it('rejects in CI before generating when KUBB_TOKEN is not set', async () => {
    delete process.env.KUBB_TOKEN

    await expect(build(baseOptions())).rejects.toThrow('KUBB_TOKEN')
    expect(publishBuild).not.toHaveBeenCalled()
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

describe('build --publish', () => {
  const tarball = Buffer.from('tarball')
  const pkg = { tarball, name: '@acme/api', version: '1.2.0', integrity: 'sha512-xyz' }
  const recorded: PublishedBuild = {
    ...published,
    version: '1.2.0',
    url: 'https://npm.pkg.github.com/@acme/api',
    publishedUrl: 'https://npm.pkg.github.com/@acme/api',
  }
  let folder: string

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'kubb-publish-test-'))
    // Runs the push like @kubb/build does, then answers the build Studio recorded.
    publishWithBuild.mockImplementation(async (_, push) => {
      const { url } = await push(pkg, {})
      return { ...recorded, publishedUrl: url, url }
    })
  })

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  /** A command that writes what it received to `seen.json`: its env and the tarball it found at KUBB_TARBALL. */
  function recordingCommand() {
    const script = join(folder, 'push.mjs')
    const seen = join(folder, 'seen.json')
    return {
      seen: async () => JSON.parse(await readFile(seen, 'utf8')) as Record<string, string>,
      write: () =>
        writeFile(
          script,
          `import { readFileSync, writeFileSync } from 'node:fs'
const { KUBB_TARBALL, KUBB_PACKAGE_NAME, KUBB_PACKAGE_VERSION, KUBB_INTEGRITY } = process.env
writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ KUBB_TARBALL, KUBB_PACKAGE_NAME, KUBB_PACKAGE_VERSION, KUBB_INTEGRITY, content: readFileSync(KUBB_TARBALL, 'utf8') }))
console.log('noise')
`,
        ),
      command: `"${process.execPath}" "${script}"`,
    }
  }

  it('runs the command with the tarball and its name, version and integrity in env, then records the filled-in URL', async () => {
    const push = recordingCommand()
    await push.write()

    await build(baseOptions({ json: true, publish: push.command, publishedUrl: 'https://npm.pkg.github.com/{name}/v/{version}' }))

    const seen = await push.seen()
    expect(seen).toMatchObject({ KUBB_PACKAGE_NAME: '@acme/api', KUBB_PACKAGE_VERSION: '1.2.0', KUBB_INTEGRITY: 'sha512-xyz', content: 'tarball' })
    expect(basename(seen.KUBB_TARBALL!)).toBe('api-1.2.0.tgz')
    expect(existsSync(dirname(seen.KUBB_TARBALL!))).toBe(false)
    expect(publishBuild).not.toHaveBeenCalled()
    // The command's own stdout goes to stderr, so stdout keeps one JSON line.
    expect(vi.mocked(console.log)).toHaveBeenCalledOnce()
    expect(printedJson()).toMatchObject({ url: 'https://npm.pkg.github.com/@acme/api/v/1.2.0', publishedUrl: 'https://npm.pkg.github.com/@acme/api/v/1.2.0' })
    expect(printedJson()).not.toHaveProperty('versionUrl')
  })

  it('prints where CI published the build instead of an install command', async () => {
    await build(baseOptions({ publish: 'true', publishedUrl: 'https://npm.pkg.github.com/{name}' }))

    const output = stripVTControlCharacters(
      vi
        .mocked(console.log)
        .mock.calls.map(([line]) => String(line))
        .join('\n'),
    )
    expect(output).toContain('✓ Published https://npm.pkg.github.com/@acme/api and recorded build build-1 for acme/api#42@c4d7e10')
    expect(output).toContain('  Where   https://npm.pkg.github.com/@acme/api')
    expect(output).not.toContain('npm i')
  })

  it('fails with the exit code when the command fails, and removes the tarball', async () => {
    const push = recordingCommand()
    await push.write()

    await expect(build(baseOptions({ publish: `${push.command} && exit 3`, publishedUrl: 'gs://acme/{name}' }))).rejects.toThrow(
      'The --publish command failed with exit code 3',
    )
    expect(existsSync(dirname((await push.seen()).KUBB_TARBALL!))).toBe(false)
  })

  it.each([
    [{ publish: 'npm publish "$KUBB_TARBALL"' }, '--publish needs --published-url'],
    [{ publishedUrl: 'gs://acme/{name}' }, '--published-url needs --publish'],
    [{ publish: 'true', publishedUrl: 'acme/{name}' }, '--published-url must be an https://, http://, s3:// or gs:// URL'],
    [{ publish: 'true', publishedUrl: 'javascript:alert(1)' }, '--published-url must be an https://, http://, s3:// or gs:// URL'],
  ])('refuses %o before generating', async (options, message) => {
    await expect(build(baseOptions(options))).rejects.toThrow(message)
    expect(publishWithBuild).not.toHaveBeenCalled()
  })

  it('asks to update an installed @kubb/build that cannot publish a build itself', async () => {
    installed.publishWith = false

    await expect(build(baseOptions({ publish: 'true', publishedUrl: 'gs://acme/{name}' }))).rejects.toThrow(
      'The installed @kubb/build cannot publish a build itself',
    )
    expect(publishBuild).not.toHaveBeenCalled()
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
