import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as shared from '@kubb/core/internal'
import * as terminal from '@kubb/core/internal/terminal'
import { usePlainOutput, useRichOutput } from '@kubb/core/internal/testing'
import { adapterOas } from '@kubb/adapter-oas'
import { ast } from '@kubb/ast'
import { type Config, createKubb, defineExtension, Diagnostics, type PostGenerateCommand, resolveMeta, type UserConfig } from '@kubb/core'
import { afterAll, afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import * as banner from '../../ui/banner.ts'
import { generate, run } from './run-generate.ts'
import * as utils from './watcher.ts'

// The real one still runs, and a test can make it throw.
vi.mock('@kubb/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@kubb/core')>()
  return { ...actual, createKubb: vi.fn(actual.createKubb) }
})

// The update check reads `KUBB_HOME`, so a notice stored by a real run never leaks into these tests.
const kubbHome = mkdtempSync(join(tmpdir(), 'kubb-cli-home-'))
beforeEach(() => {
  vi.stubEnv('KUBB_HOME', kubbHome)
  // A failing run sends an event, and a test must not send a real one.
  vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
})
afterEach(() => void vi.unstubAllEnvs())
afterAll(() => rmSync(kubbHome, { recursive: true, force: true }))

type BootstrapOptions = {
  /**
   * Reject the config load, with this error or a plain one, so the group has a failure to report.
   */
  fail?: boolean | Error
  /** Runs as on an interactive terminal, with the banner, steps, and the human summary. */
  rich?: boolean
  logLevel?: 'silent' | 'info' | 'verbose'
  /**
   * Configs the mocked loader returns. Empty renders only the Configuration group.
   */
  configs?: Array<Config>
  watch?: boolean
  dryRun?: boolean
}

/**
 * Runs the command with no configs to generate, so only the bootstrap Configuration group renders.
 */
async function bootstrap({ fail = false, rich = false, logLevel = 'info', configs = [], watch = false, dryRun = false }: BootstrapOptions = {}) {
  const lines: Array<string> = []
  // What reached stdout alone.
  const stdout: Array<string> = []
  using _output = rich ? useRichOutput() : usePlainOutput()
  using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => {
    lines.push(String(line))
    stdout.push(String(line))
  })
  using _warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  using _error = vi.spyOn(console, 'error').mockImplementation((line = '') => void lines.push(String(line)))
  using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
  using _exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
  using _configs = vi
    .spyOn(shared, 'loadConfigs')
    .mockImplementation(() =>
      fail
        ? Promise.reject(fail instanceof Error ? fail : new Error('Config not defined'))
        : Promise.resolve({ configs, configPath: `${process.cwd()}/kubb.config.ts` }),
    )

  await run({ logLevel, watch, dryRun }).catch((error: Error) => void lines.push(error.message))
  // A failed build sets `exitCode` instead of calling `exit()`, so telemetry can finish; record it the same way.
  if (process.exitCode) lines.push(`exit ${process.exitCode}`)
  process.exitCode = undefined

  return Object.assign(lines, { stdout, fetchCalls: _fetch.mock.calls.length })
}

describe('bootstrap configuration group', () => {
  it('prints the banner, then spins while the config loads and reports what it loaded', async () => {
    using _banner = vi.spyOn(banner, 'getBanner').mockReturnValue('banner')
    const lines = await bootstrap({ rich: true })

    expect(lines[0]).toBe('banner')
    expect(lines).toContain('Loading config')
    expect(lines).toContain('Loaded kubb.config.ts')
    expect(lines).toContain('0 configs ready')
  })

  it('marks the step failed and closes the group when the config cannot load', async () => {
    const lines = await bootstrap({ fail: true, rich: true })

    expect(lines).toContain('✗ Config failed loading')
    expect(lines).toContain('✗ Configuration failed')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('reports a diagnostic thrown while the config file runs with its code', async () => {
    // An extension without `meta.name` throws KUBB_INVALID_PLUGIN_OPTIONS.
    const cause = (() => {
      try {
        return resolveMeta({})
      } catch (error) {
        return error
      }
    })()

    const lines = await bootstrap({ fail: new Error('Config failed loading', { cause }) })

    expect(lines.some((line) => line.includes('error KUBB_INVALID_PLUGIN_OPTIONS') && line.includes('no `meta.name`'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints only a headline and the error in plain output when the config cannot load', async () => {
    const lines = await bootstrap({ fail: new Error('Config failed loading: kubb.config.ts', { cause: new Error('boom') }) })

    expect(lines.stdout[0]).toBe('✗ kubb generate failed · the config did not load')
    expect(lines.stdout.some((line) => line.startsWith('error KUBB_') && line.includes('boom'))).toBe(true)
    expect(lines).not.toContain('Loading config')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints only the error in plain output at silent when the config cannot load', async () => {
    const lines = await bootstrap({ fail: new Error('Config failed loading: kubb.config.ts', { cause: new Error('boom') }), logLevel: 'silent' })

    expect(lines.stdout[0]).toMatch(/^error KUBB_/)
    expect(lines.stdout.join('\n')).toContain('caused by: boom')
    expect(lines.stdout.join('\n')).not.toContain('kubb generate failed')
    expect(lines.at(-1)).toBe('exit 1')
  })
})

const CI_VARIABLES = [
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'BITBUCKET_BUILD_NUMBER',
  'JENKINS_URL',
  'CIRCLECI',
  'TRAVIS',
  'TEAMCITY_VERSION',
  'BUILDKITE',
  'TF_BUILD',
]

describe('update notice', () => {
  afterEach(() => rmSync(join(kubbHome, 'cache'), { recursive: true, force: true }))

  it('prints the notice from a fresh stored check without asking the registry, and never in plain output', async () => {
    for (const name of CI_VARIABLES) vi.stubEnv(name, '')
    mkdirSync(join(kubbHome, 'cache'), { recursive: true })
    writeFileSync(join(kubbHome, 'cache', 'update-check.json'), JSON.stringify({ version: '99.0.0', checkedAt: Date.now() }))

    const lines = await bootstrap({ rich: true })

    expect(lines.some((line) => line.includes('v99.0.0'))).toBe(true)
    expect(lines.fetchCalls).toBe(0)
    expect((await bootstrap()).some((line) => line.includes('v99.0.0'))).toBe(false)
  })
})

describe('banner', () => {
  it('prints the banner before loading the config', async () => {
    using _banner = vi.spyOn(banner, 'getBanner').mockReturnValue('banner')
    const lines = await bootstrap({ rich: true })

    expect(lines[0]).toBe('banner')
    expect(lines).toContain('Loaded kubb.config.ts')
  })
})

describe('summary output', () => {
  const config = {
    root: process.cwd(),
    input: './does-not-exist.yaml',
    output: { path: './gen', format: false, lint: false },
    adapter: adapterOas(),
    plugins: [],
  } satisfies UserConfig

  it('prints a URL input without its password and query', async () => {
    const input = 'https://user:secret@example.com/openapi.yaml?token=secret'
    const lines = await bootstrap({ configs: [{ ...config, input }], rich: true })

    expect(lines).toContain('kubb https://example.com/openapi.yaml')
    expect(lines.join('\n')).not.toContain('secret')
  })

  it('reports a failure for a config written without defineConfig', async () => {
    // `loadConfigs` hands the exported object through as a `Config`, without the defaults `defineConfig` adds.
    const lines = await bootstrap({ configs: [config], rich: true })

    expect(lines.some((line) => line.includes('✗ Generation failed · 1 error'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints the plain summary without the banner, spinners, or step lines', async () => {
    const lines = await bootstrap({ configs: [config] })
    const stdout = lines.stdout.join('\n')

    expect(stdout).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(stdout.match(/^error KUBB_/gm)).toHaveLength(1)
    expect(stdout).toContain('output: ./gen')
    expect(stdout).toContain('next: fix the errors above, then run `kubb generate` again')
    expect(lines.filter((line) => line.includes('Generation failed') || line.includes('Parsing spec'))).toStrictEqual([])
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints only the error rows in plain output at silent', async () => {
    const lines = await bootstrap({ configs: [config], logLevel: 'silent' })
    const stdout = lines.stdout.join('\n')

    expect(stdout).toMatch(/^error KUBB_/)
    expect(stdout.match(/^error KUBB_/gm)).toHaveLength(1)
    expect(stdout).not.toMatch(/^. kubb generate/m)
  })

  it('starts the plain output with the failed headline when generation throws', async () => {
    vi.mocked(createKubb).mockImplementationOnce(() => {
      throw new Error('summary failed')
    })

    const lines = await bootstrap({ configs: [config] })

    expect(lines.stdout[0]).toBe('✗ kubb generate failed')
    expect(lines.stdout.join('\n')).toContain('summary failed')
    expect(lines.at(-1)).toBe('exit 1')
  })
})

describe('shared schemas', () => {
  it('reports what the adapter finds while parsing a spec for detection, and fails the run', async () => {
    const withRef = (name: string, ref: string) =>
      ({
        root: process.cwd(),
        input: {
          openapi: '3.0.3',
          info: { title: name, version: '1' },
          paths: {},
          components: { schemas: { Name: { type: 'string' }, Pet: { type: 'object', properties: { name: { $ref: ref } } } } },
        },
        output: { path: `./gen/${name}`, write: false, format: false, lint: false },
        shared: { path: './gen/common' },
        adapter: adapterOas(),
        plugins: [],
      }) satisfies UserConfig as unknown as Config

    const lines = await bootstrap({ configs: [withRef('pets', '#/components/schemas/Name'), withRef('shop', '#/components/schemas/Missing')] })

    expect(lines.some((line) => line.includes(Diagnostics.code.refNotFound))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it.each([
    [true, null],
    [false, 'stale'],
  ])('empties the shared directory once, before the first config that writes to it, when a later config sets output.clean: %s', async (clean, expected) => {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cli-shared-'))
    const sharedPath = (file: string) => join(root, 'gen', 'common', file)
    const readShared = (file: string) => (existsSync(sharedPath(file)) ? readFileSync(sharedPath(file), 'utf8') : null)
    mkdirSync(join(root, 'gen', 'common'), { recursive: true })
    writeFileSync(sharedPath('stale.ts'), 'stale')
    // The first config writes this file after its clean, so a second clean would remove it.
    const writesShared = defineExtension({
      kind: 'plugin',
      meta: { name: 'writes-shared' },
      setup: () => ({
        files: [
          ast.factory.createFile({
            path: sharedPath('animals.ts'),
            baseName: 'animals.ts',
            sources: [ast.factory.createSource({ nodes: [ast.factory.createText('animals')] })],
            imports: [],
            exports: [],
          }),
        ],
      }),
    })()
    const configs = ['animals', 'fruits'].map(
      (name, index) =>
        ({
          root,
          input: { openapi: '3.0.3', info: { title: name, version: '1' }, paths: {} },
          output: { path: `./gen/${name}`, clean: clean && index === 1, format: false, lint: false },
          shared: { path: './gen/common' },
          adapter: adapterOas(),
          plugins: index === 0 ? [writesShared] : [],
        }) satisfies UserConfig as unknown as Config,
    )

    try {
      await bootstrap({ configs })

      expect(readShared('stale.ts')).toBe(expected)
      expect(readShared('animals.ts')).toBe('animals\n')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

/** The code of each diagnostic a run handed to telemetry. */
function sentCodes(report: Mock<(result: terminal.RunResult) => Promise<void>>): Array<string> {
  return report.mock.calls.flatMap(([result]) => (result.diagnostics ?? []).map((diagnostic) => diagnostic.code))
}

describe('telemetry', () => {
  it('sends one event for a run of several configs, failed when one of them failed', async () => {
    const report = vi.fn(async (_result: terminal.RunResult) => {})
    using trackRun = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    const spec = (name: string, ref: string) =>
      ({
        root: process.cwd(),
        input: {
          openapi: '3.0.3',
          info: { title: name, version: '1' },
          paths: {},
          components: { schemas: { Pet: { type: 'object', properties: { name: { $ref: ref } } } } },
        },
        output: { path: `./gen/${name}`, write: false, format: false, lint: false },
        adapter: adapterOas(),
        plugins: [defineExtension({ kind: 'plugin', meta: { name: `plugin-${name}` } })()],
      }) satisfies UserConfig as unknown as Config

    await bootstrap({ configs: [spec('pets', '#/components/schemas/Pet'), spec('shop', '#/components/schemas/Missing')] })

    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'failed',
        plugins: [expect.objectContaining({ name: 'plugin-pets' }), expect.objectContaining({ name: 'plugin-shop' })],
        filesCreated: 0,
        nodeCounts: { schemas: 2, operations: 0 },
        steps: [],
      }),
    )
    expect(sentCodes(report).filter((code) => code === Diagnostics.code.refNotFound)).toHaveLength(1)
  })

  it('sends a failed event with the diagnostic when the config cannot load', async () => {
    const report = vi.fn(async (_result: terminal.RunResult) => {})
    using trackRun = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    const cause = new Diagnostics.Error({ code: Diagnostics.code.configFailed, severity: 'error', message: 'kubb.config.ts threw' })

    await bootstrap({ fail: new Error('Config failed loading', { cause }) })

    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith({ status: 'failed', diagnostics: [expect.objectContaining({ code: Diagnostics.code.configFailed })] })
  })
})

describe('generate', () => {
  const config = (output: Partial<Config['output']> = {}) =>
    ({
      root: process.cwd(),
      input: { openapi: '3.0.3', info: { title: 'pets', version: '1' }, paths: {} },
      output: { path: './gen/pets', write: false, format: false, lint: false, ...output },
      adapter: adapterOas(),
      plugins: [],
    }) satisfies UserConfig as unknown as Config

  it('returns the result and prints nothing with json', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _configs = vi.spyOn(shared, 'loadConfigs').mockResolvedValue({ configs: [config()], configPath: `${process.cwd()}/kubb.config.ts` })

    expect(await run({ logLevel: 'info', watch: false, json: true })).toStrictEqual({
      status: 'success',
      files: 0,
      dryRun: false,
      diagnostics: [],
      warnings: [],
    })
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('returns a config that does not load as a failed result with json', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using _configs = vi.spyOn(shared, 'loadConfigs').mockRejectedValue(new Error('Config not defined'))

    const result = await run({ logLevel: 'info', watch: false, json: true })

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(result).toMatchObject({ status: 'failed', files: 0, diagnostics: [{ severity: 'error', message: 'Config not defined' }] })
    expect(log).not.toHaveBeenCalled()
  })

  it('sends one failed telemetry event when one config fails early and one succeeds', async () => {
    // An unknown formatter fails the config before its `kubb:run:start`.
    const invalid = config({ format: 'unknown' as never })
    const report = vi.fn(async (_result: terminal.RunResult) => {})
    using trackRun = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)

    expect(await generate({ configs: [invalid, config()], summary: { push: async () => {}, close: async () => {}, watch: () => {} } })).toMatchObject({
      succeeded: false,
    })
    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
    expect(sentCodes(report).filter((code) => code === Diagnostics.code.invalidConfig)).toHaveLength(1)
  })

  it('sends one failed telemetry event when the summary cannot be drawn', async () => {
    const report = vi.fn(async (_result: terminal.RunResult) => {})
    using _trackRun = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    const push = async () => {
      throw new Error('Cannot draw')
    }

    await expect(generate({ configs: [config()], summary: { push, close: async () => {}, watch: () => {} } })).rejects.toThrow('Cannot draw')
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', diagnostics: [expect.objectContaining({ message: 'Cannot draw' })] }))
  })
})

describe('output passes', () => {
  const node = process.execPath
  const petStore = fileURLToPath(new URL('../../../../adapter-oas/mocks/pet-store.yaml', import.meta.url))
  const roots: Array<string> = []

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  /**
   * A config whose build succeeds in a temp root, so only `output.postGenerate` decides the outcome.
   */
  function withPostGenerate(postGenerate: Array<PostGenerateCommand>): Config {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cli-run-'))
    roots.push(root)
    const config = {
      root,
      input: petStore,
      output: { path: './gen', format: false, lint: false, postGenerate },
      adapter: adapterOas(),
      plugins: [],
    } satisfies UserConfig

    return config
  }

  it('fails the run when a post-generate command exits non-zero, under a failed step heading', async () => {
    const lines = await bootstrap({ configs: [withPostGenerate([{ name: 'types', command: `"${node}" -e "process.exit(1)"` }])], rich: true })

    expect(lines.some((line) => line.startsWith('✗ Post-generate command failed'))).toBe(true)
    expect(lines.some((line) => line.startsWith('✗ types  exit code 1 · '))).toBe(true)
    expect(lines.some((line) => line.includes('Post-generate command failed: ') && line.includes('KUBB_POST_GENERATE_FAILED'))).toBe(true)
    expect(lines.some((line) => line.includes('✗ Generation failed · 1 error'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })
})

describe('formatted output', () => {
  const roots: Array<string> = []

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  // Unformatted on purpose: oxfmt rewrites both files, so the bytes on disk differ from what Kubb printed.
  const writesFiles = defineExtension({
    kind: 'plugin',
    meta: { name: 'writes-files' },
    setup: (_options, { config }) => ({
      files: (
        [
          ['pet.ts', 'export const pet = {name:"cat",   tags:[1,2]}'],
          ['types/index.ts', 'export type Pet = {name:string}'],
          // Not under `output.path`: the summary compares this one too.
          ['../client.ts', 'export const client = 1'],
          // Named by its real path, not through `output.path`, the way a plugin with a hard-coded folder does.
          [join(config.root, 'src/gen/fixed.ts'), 'export const fixed = 1'],
        ] as const
      ).map(([name, source]) =>
        ast.factory.createFile({
          path: resolve(config.root, config.output.path, name),
          baseName: name.split('/').pop() as `${string}.ts`,
          sources: [ast.factory.createSource({ nodes: [ast.factory.createText(source)] })],
          imports: [],
          exports: [],
        }),
      ),
    }),
  })

  function project() {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cli-formatted-'))
    roots.push(root)
    const config = {
      root,
      input: { openapi: '3.0.3', info: { title: 'pets', version: '1' }, paths: {} },
      output: { path: './src/gen', format: 'oxfmt', lint: false },
      adapter: adapterOas(),
      plugins: [writesFiles()],
    } satisfies UserConfig as unknown as Config
    const file = (name: string) => join(root, 'src/gen', name)
    // Every file under the root with its content.
    const snapshot = () =>
      Object.fromEntries(
        readdirSync(root, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name), 'utf8')]),
      )

    return { root, config, file, snapshot }
  }

  it('counts every file as unchanged on a second run, and writes the same files', async () => {
    const { config, file, snapshot } = project()
    await bootstrap({ configs: [config] })
    // The formatter ran: the stored bytes are not the ones the plugin produced.
    expect(readFileSync(file('pet.ts'), 'utf8')).toContain('name: "cat"')
    const before = snapshot()

    const lines = await bootstrap({ configs: [config], rich: true })

    expect(lines.some((line) => line.includes('✓ Already up to date · 4 unchanged'))).toBe(true)
    expect(snapshot()).toStrictEqual(before)
  })

  it('writes nothing on a dry run, and leaves out the formatter without a warning', async () => {
    const { config, snapshot } = project()

    const lines = await bootstrap({ configs: [config], dryRun: true })

    expect(lines.join('\n')).toMatch(/^✓ kubb generate · 4 files built in memory · /)
    expect(lines.join('\n')).not.toContain('KUBB_OUTPUT_PASSES_SKIPPED')
    expect(snapshot()).toStrictEqual({})
  })

  it('keeps the summary of each config when two configs share an output folder', async () => {
    const { config } = project()

    const lines = await bootstrap({
      configs: [
        { ...config, name: 'first' },
        { ...config, name: 'second' },
      ],
    })

    const stdout = lines.stdout.join('\n')
    expect(stdout).toContain('config: first')
    expect(stdout).toContain('config: second')
    expect(lines.at(-1)).not.toMatch(/^exit /)
  })

  it('names the watched file once and keeps watching until SIGTERM, then exits 143', async () => {
    const target = project()
    const spec = join(target.root, 'openapi.json')
    writeFileSync(spec, JSON.stringify(target.config.input))
    const watched = { ...target.config, input: spec } as Config
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => void lines.push(String(line)))
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _output = usePlainOutput()
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(shared, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    let settled = false
    const running = (async () => {
      try {
        await run({ logLevel: 'info', watch: true })
      } finally {
        settled = true
      }
    })()

    await vi.waitFor(() => expect(existsSync(target.file('pet.ts'))).toBe(true), { timeout: 10_000 })
    await new Promise((done) => setTimeout(done, 50))
    // The watcher is still running.
    expect(settled).toBe(false)

    process.emit('SIGTERM')
    await running

    expect(process.exitCode).toBe(143)
    process.exitCode = undefined
    expect(lines.filter((line) => line.startsWith('watching: '))).toStrictEqual([`watching: ${relative(process.cwd(), spec)}`])
  })

  it('says in plain output that watch mode generates once without a local input file', async () => {
    const lines = await bootstrap({ configs: [project().config], watch: true })

    expect(lines.stdout.some((line) => line.includes('Watch mode only follows a local `input` file'))).toBe(true)
  })

  it('sends telemetry for the first watch build only', async () => {
    const target = project()
    const spec = join(target.root, 'openapi.json')
    writeFileSync(spec, JSON.stringify(target.config.input))
    const watched = { ...target.config, input: spec } as Config
    const report = vi.fn(async (_result: terminal.RunResult) => {})
    using trackRun = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    let rebuilt: Promise<void> | undefined
    // The watcher fires one change right away, so the session builds twice.
    using _watcher = vi.spyOn(utils, 'startWatcher').mockImplementation(async (_paths, rebuild) => {
      rebuilt = rebuild([spec])
      return async () => {}
    })
    using _stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _output = usePlainOutput()
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(shared, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    const running = run({ logLevel: 'info', watch: true })

    await vi.waitFor(() => expect(rebuilt).toBeDefined(), { timeout: 10_000 })
    await rebuilt
    process.emit('SIGTERM')
    await running
    process.exitCode = undefined

    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
  })
})
