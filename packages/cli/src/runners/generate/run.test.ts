import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adapterOas } from '@kubb/adapter-oas'
import { ast } from '@kubb/ast'
import {
  type Config,
  createReporter,
  defineExtension,
  Diagnostics,
  fsStorage,
  Harness,
  Hookable,
  jsonReporter,
  Kubb,
  type KubbHooks,
  memoryStorage,
  type PostGenerateCommand,
  type ReporterName,
  resolveMeta,
  type UserConfig,
} from '@kubb/core'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as config from '../../config.ts'
import { createRichLines } from '../../mocks.ts'
import * as telemetry from '../../telemetry.ts'
import * as log from '../../ui/log.ts'
import * as mascot from '../../ui/mascot.ts'
import * as env from '../../utils/env.ts'
import { generate, run } from './run.ts'
import * as utils from './utils.ts'

// The update check reads `KUBB_HOME`, so a notice stored by a real run never leaks into these tests.
const kubbHome = mkdtempSync(join(tmpdir(), 'kubb-cli-home-'))
beforeEach(() => void vi.stubEnv('KUBB_HOME', kubbHome))
afterEach(() => void vi.unstubAllEnvs())
afterAll(() => rmSync(kubbHome, { recursive: true, force: true }))

/** Runs as on an interactive terminal, drawn as lines on `console.log`, without colors. */
function useRichOutput(): Disposable {
  const spies = [
    vi.spyOn(env, 'isRichOutput').mockReturnValue(true),
    vi.spyOn(log, 'writer').mockImplementation(() => createRichLines((line) => console.log(line))),
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true),
  ]
  const { hasColors } = process.stdout
  process.stdout.hasColors = () => false

  return {
    [Symbol.dispose]() {
      for (const spy of spies) spy.mockRestore()
      process.stdout.hasColors = hasColors
    },
  }
}

type BootstrapOptions = {
  /**
   * Reject the config load, with this error or a plain one, so the group has a failure to report.
   */
  fail?: boolean | Error
  reporters?: Array<ReporterName>
  /** Runs as on an interactive terminal, with the banner, steps, and the human summary. */
  rich?: boolean
  logLevel?: 'silent' | 'info'
  /**
   * Configs the mocked loader returns. Empty renders only the Configuration group.
   */
  configs?: Array<Config>
  check?: boolean
  diff?: boolean
  force?: boolean
  lockfile?: boolean
  dryRun?: boolean
  watch?: boolean
}

/**
 * Runs the command with no configs to generate, so only the bootstrap Configuration group renders.
 */
async function bootstrap({
  fail = false,
  reporters,
  rich = false,
  logLevel = 'info',
  configs = [],
  check,
  diff,
  force,
  lockfile = true,
  dryRun,
  watch = false,
}: BootstrapOptions = {}) {
  const lines: Array<string> = []
  // What reached stdout alone, since `json` keeps it for the report.
  const stdout: Array<string> = []
  using _rich = rich ? useRichOutput() : vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
  using _tty = vi.spyOn(env, 'canUseTTY').mockReturnValue(false)
  using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => {
    lines.push(String(line))
    stdout.push(String(line))
  })
  using _warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  using _error = vi.spyOn(console, 'error').mockImplementation((line = '') => void lines.push(String(line)))
  using _fetch = vi.spyOn(Harness.prototype, 'fetch').mockRejectedValue(new Error('offline'))
  using _exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`exit ${code}`)
  }) as never)
  using _configs = vi
    .spyOn(config, 'loadConfigs')
    .mockImplementation(() =>
      fail
        ? Promise.reject(fail instanceof Error ? fail : new Error('Config not defined'))
        : Promise.resolve({ configs, configPath: `${process.cwd()}/kubb.config.ts` }),
    )

  await run({ logLevel, watch, reporters, check, diff, force, lockfile, dryRun }).catch((error: Error) => void lines.push(error.message))
  // A failed build sets `exitCode` instead of calling `exit()`, so telemetry can finish; record it the same way.
  if (process.exitCode) lines.push(`exit ${process.exitCode}`)
  process.exitCode = undefined

  return Object.assign(lines, { stdout, fetchCalls: _fetch.mock.calls.length })
}

/** Runs `bootstrap` and returns what the `json` reporter wrote to stdout directly too. */
async function bootstrapWritten(options: BootstrapOptions) {
  const written: Array<string> = []
  using _write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    written.push(String(chunk))
    return true
  })
  const lines = await bootstrap(options)
  return Object.assign(lines, { written: written.join('') })
}

describe('bootstrap configuration group', () => {
  it('spins while the config loads and reports what it loaded', async () => {
    const lines = await bootstrap({ rich: true })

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
    // An extension with neither `meta.name` nor `name` throws KUBB_INVALID_PLUGIN_OPTIONS.
    const cause = (() => {
      try {
        resolveMeta({})
      } catch (error) {
        return error
      }
    })()

    const lines = await bootstrap({ fail: new Error('Config failed loading', { cause }) })

    expect(lines.some((line) => line.includes('error KUBB_INVALID_PLUGIN_OPTIONS') && line.includes('neither `meta.name` nor `name`'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('writes a config failure to stderr, not stdout, when json owns stdout', async () => {
    const lines = await bootstrap({ fail: new Error('Config failed loading: kubb.config.ts', { cause: new Error('boom') }), reporters: ['json'] })

    expect(lines.stdout).toStrictEqual([])
    expect(lines.some((line) => line.includes('Config failed loading: kubb.config.ts'))).toBe(true)
    expect(lines.some((line) => line.includes('caused by: boom'))).toBe(true)
  })

  it('prints a failed json report when the config cannot load', async () => {
    const lines = await bootstrapWritten({ fail: new Error('Config failed loading: kubb.config.ts', { cause: new Error('boom') }), reporters: ['json'] })

    const [report] = JSON.parse(lines.written) as Array<{ diagnostics: Array<unknown> }>
    expect(report).toMatchObject({ status: 'failed', counts: { errors: 1 } })
    expect(report?.diagnostics[0]).toMatchObject({ severity: 'error', message: 'boom' })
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

  it('writes nothing of its own when json owns stdout', async () => {
    const lines = await bootstrap({ reporters: ['json'] })

    expect([...lines]).toStrictEqual([])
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

  it('prints the notice from a fresh stored check without asking the registry', async () => {
    for (const name of CI_VARIABLES) vi.stubEnv(name, '')
    mkdirSync(join(kubbHome, 'cache'), { recursive: true })
    writeFileSync(join(kubbHome, 'cache', 'update-check.json'), JSON.stringify({ version: '99.0.0', checkedAt: Date.now() }))

    const lines = await bootstrap({ rich: true })

    expect(lines.some((line) => line.includes('v99.0.0'))).toBe(true)
    expect(lines.fetchCalls).toBe(0)
  })

  it('leaves the notice out of plain output', async () => {
    for (const name of CI_VARIABLES) vi.stubEnv(name, '')
    mkdirSync(join(kubbHome, 'cache'), { recursive: true })
    writeFileSync(join(kubbHome, 'cache', 'update-check.json'), JSON.stringify({ version: '99.0.0', checkedAt: Date.now() }))

    const lines = await bootstrap()

    expect(lines.some((line) => line.includes('v99.0.0'))).toBe(false)
  })
})

describe('banner', () => {
  /** Stands in for the banner: it plays until `run` cuts it, then logs that it did. */
  function spyOnBanner() {
    return vi
      .spyOn(mascot, 'logBanner')
      .mockImplementation(({ signal }) => new Promise((resolve) => signal?.addEventListener('abort', () => resolve(console.log('banner cut')))))
  }

  it('cuts the banner once the config loads, before anything else prints', async () => {
    using _banner = spyOnBanner()
    const lines = await bootstrap({ rich: true })

    expect(lines[0]).toBe('banner cut')
    expect(lines).toContain('Loaded kubb.config.ts')
  })

  it('cuts the banner, then prints the error and exits with 1 when the config fails during it', async () => {
    using _banner = spyOnBanner()
    const lines = await bootstrap({ fail: true, rich: true })

    expect(lines[0]).toBe('banner cut')
    expect(lines).toContain('✗ Config failed loading')
    expect(lines.at(-1)).toBe('exit 1')
  })
})

describe('reporters', () => {
  const config = {
    root: process.cwd(),
    input: './does-not-exist.yaml',
    output: { path: './gen', format: false, lint: false },
    adapter: adapterOas(),
    plugins: [],
  } satisfies UserConfig

  it('reports a failure for a config written without defineConfig', async () => {
    // `loadConfigs` hands the exported object through as a `Config`, without `reporters`.
    const lines = await bootstrap({ configs: [config as unknown as Config], rich: true })

    expect(lines.some((line) => line.includes('✗ Generation failed · 1 error'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it.each([[false], [true]])('reports KUBB_INVALID_CONFIG for a config without output.path (check: %s)', async (check) => {
    // A JavaScript config can leave out `output.path` without a type error.
    const withoutPath = { ...config, output: { format: false, lint: false } } as unknown as Config

    const lines = await bootstrap({ configs: [withoutPath], check })

    expect(lines.some((line) => line.includes('KUBB_INVALID_CONFIG'))).toBe(true)
    expect(lines.some((line) => line.includes('TypeError'))).toBe(false)
    expect(lines.at(-1)).toBe(check ? 'exit 2' : 'exit 1')
  })

  it('prints the plain summary without the banner, spinners, or step lines', async () => {
    const lines = await bootstrap({ configs: [config as unknown as Config] })
    const stdout = lines.stdout.join('\n')

    expect(stdout).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(stdout).toContain('output: ./gen')
    expect(stdout).toContain('next: fix the errors above, then run `kubb generate` again')
    expect(lines.filter((line) => line.includes('Generation failed') || line.includes('Parsing spec'))).toStrictEqual([])
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints each problem once in plain output, in the summary', async () => {
    const lines = await bootstrap({ configs: [config as unknown as Config] })

    expect(lines.stdout.join('\n').match(/^error KUBB_/gm)).toHaveLength(1)
  })

  it('prints no summary for a config whose reporters leave out cli, as in an interactive terminal', async () => {
    const lines = await bootstrap({ configs: [{ ...config, reporters: [jsonReporter] } as unknown as Config] })

    expect(lines.stdout).toStrictEqual([])
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints nothing of its own in plain output when only another reporter runs', async () => {
    const report = vi.fn()
    const file = createReporter({ name: 'file', report })

    const lines = await bootstrap({ configs: [{ ...config, reporters: [file] } as unknown as Config], reporters: ['file'] })

    expect(report).toHaveBeenCalledOnce()
    expect(lines.stdout).toStrictEqual([])
  })

  it('prints only the error rows in plain output at silent', async () => {
    const lines = await bootstrap({ configs: [config as unknown as Config], logLevel: 'silent' })
    const stdout = lines.stdout.join('\n')

    expect(stdout).toMatch(/^error KUBB_/)
    expect(stdout.match(/^error KUBB_/gm)).toHaveLength(1)
    expect(stdout).not.toMatch(/^. kubb generate/m)
  })

  it('lets json own stdout outside an interactive terminal', async () => {
    const lines = await bootstrapWritten({ configs: [config as unknown as Config], reporters: ['json'] })

    expect(lines.stdout).toStrictEqual([])
    expect(JSON.parse(lines.written)).toMatchObject([{ status: 'failed' }])
  })

  it('starts the plain output with the failed headline when generation throws', async () => {
    using _generate = vi.spyOn(Kubb, 'generate').mockImplementation(() => {
      throw new Error('lockfile write failed')
    })

    const lines = await bootstrap({ configs: [config as unknown as Config] })

    expect(lines.stdout[0]).toBe('✗ kubb generate failed')
    expect(lines.stdout.join('\n')).toContain('lockfile write failed')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints only the error in plain output at silent when generation throws', async () => {
    using _generate = vi.spyOn(Kubb, 'generate').mockImplementation(() => {
      throw new Error('lockfile write failed')
    })

    const lines = await bootstrap({ configs: [config as unknown as Config], logLevel: 'silent' })

    expect(lines.stdout[0]).toMatch(/^error KUBB_/)
    expect(lines.stdout.join('\n')).toContain('lockfile write failed')
    expect(lines.stdout.join('\n')).not.toContain('kubb generate failed')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints only the failed json report when an error ends a run of several configs early', async () => {
    const generate = Kubb.generate.bind(Kubb)
    using _generate = vi.spyOn(Kubb, 'generate').mockImplementation(async function* (configs, options) {
      yield* generate(configs.slice(0, 1), options)
      throw new Error('second config crashed')
    })

    const lines = await bootstrapWritten({ configs: [config, config] as unknown as Array<Config>, reporters: ['json'] })

    // The json reporter drains at `kubb:lifecycle:end`, which the error skips, so the first config's report is lost.
    const reports = JSON.parse(lines.written) as Array<{ status: string; diagnostics: Array<{ message: string }> }>
    expect(reports).toHaveLength(1)
    expect(reports[0]).toMatchObject({ status: 'failed', diagnostics: [{ message: 'second config crashed' }] })
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('writes the run log to stderr, not stdout, when json owns stdout', async () => {
    const lines = await bootstrap({ configs: [config as unknown as Config], reporters: ['json'] })

    expect(lines.stdout).toStrictEqual([])
    expect(lines.some((line) => line.includes('✗ kubb generate failed · 1 error'))).toBe(true)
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
        output: { path: `./gen/${name}`, format: false, lint: false },
        shared: { path: './gen/common' },
        adapter: adapterOas(),
        plugins: [],
        storage: memoryStorage(),
      }) satisfies UserConfig as unknown as Config

    const lines = await bootstrap({ configs: [withRef('pets', '#/components/schemas/Name'), withRef('shop', '#/components/schemas/Missing')] })

    expect(lines.some((line) => line.includes(Diagnostics.code.refNotFound))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it.each([
    [true, null],
    [false, 'stale'],
  ])('empties the shared directory once, before the first config that writes to it, when a later config sets output.clean: %s', async (clean, expected) => {
    const storage = memoryStorage()
    const shared = (file: string) => join(process.cwd(), 'gen', 'common', file)
    await storage.writeItem(shared('stale.ts'), 'stale')
    // Writes into the shared directory after the first config's clean, so a second clean would remove it.
    const writesShared = defineExtension({
      kind: 'plugin',
      meta: { name: 'writes-shared' },
      hooks: {
        async 'kubb:build:end'() {
          await storage.writeItem(shared('animals.ts'), 'animals')
        },
      },
    })()
    const configs = ['animals', 'fruits'].map(
      (name, index) =>
        ({
          root: process.cwd(),
          input: { openapi: '3.0.3', info: { title: name, version: '1' }, paths: {} },
          output: { path: `./gen/${name}`, clean: clean && index === 1, format: false, lint: false },
          shared: { path: './gen/common' },
          adapter: adapterOas(),
          plugins: index === 0 ? [writesShared] : [],
          storage,
        }) satisfies UserConfig as unknown as Config,
    )

    await bootstrap({ configs })

    expect(await storage.readItem(shared('stale.ts'))).toBe(expected)
    expect(await storage.readItem(shared('animals.ts'))).toBe('animals')
  })
})

describe('telemetry', () => {
  it('sends one event for a run of several configs, failed when one of them failed', async () => {
    const report = vi.fn(async () => {})
    using trackRun = vi.spyOn(telemetry, 'trackRun').mockReturnValue(report)
    const spec = (name: string, ref: string) =>
      ({
        root: process.cwd(),
        input: {
          openapi: '3.0.3',
          info: { title: name, version: '1' },
          paths: {},
          components: { schemas: { Pet: { type: 'object', properties: { name: { $ref: ref } } } } },
        },
        output: { path: `./gen/${name}`, format: false, lint: false },
        adapter: adapterOas(),
        plugins: [defineExtension({ kind: 'plugin', meta: { name: `plugin-${name}` }, hooks: {} })()],
        storage: memoryStorage(),
      }) satisfies UserConfig as unknown as Config

    await bootstrap({ configs: [spec('pets', '#/components/schemas/Pet'), spec('shop', '#/components/schemas/Missing')] })

    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'failed',
        plugins: [expect.objectContaining({ name: 'plugin-pets' }), expect.objectContaining({ name: 'plugin-shop' })],
        diagnostics: expect.arrayContaining([expect.objectContaining({ code: Diagnostics.code.refNotFound })]),
      }),
    )
  })
})

describe('generate', () => {
  const config = (output: Partial<Config['output']> = {}) =>
    ({
      root: process.cwd(),
      input: { openapi: '3.0.3', info: { title: 'pets', version: '1' }, paths: {} },
      output: { path: './gen/pets', format: false, lint: false, ...output },
      adapter: adapterOas(),
      plugins: [],
      storage: memoryStorage(),
    }) satisfies UserConfig as unknown as Config
  // An unknown formatter fails the config before `kubb:generation:end`.
  const invalid = () => config({ format: 'unknown' as never })

  it.each([
    ['one config fails early and one succeeds', () => [invalid(), config()]],
    ['every config fails early', () => [invalid(), invalid()]],
  ])('sends one failed telemetry event when %s', async (_name, configs) => {
    const report = vi.fn(async () => {})
    using trackRun = vi.spyOn(telemetry, 'trackRun').mockReturnValue(report)

    expect(await generate({ configs: configs(), hooks: new Hookable<KubbHooks>() })).toBe(false)
    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }))
  })
})

describe('output passes', () => {
  const node = process.execPath
  const petStore = fileURLToPath(new URL('../../../../core/mocks/petStore.yaml', import.meta.url))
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
      storage: fsStorage(),
    } satisfies UserConfig

    return config as unknown as Config
  }

  it('runs the post-generate hooks from core and reports each one', async () => {
    const lines = await bootstrap({ configs: [withPostGenerate([{ name: 'types', command: `"${node}" -e "process.exit(0)"` }])], rich: true })

    expect(lines.some((line) => line.startsWith('✓ types in '))).toBe(true)
    expect(lines.some((line) => line.startsWith('Post-generate hooks completed in '))).toBe(true)
    expect(lines.some((line) => line.includes('✓ Generated ') || line.includes('✓ Already up to date'))).toBe(true)
    expect(lines.filter((line) => line.startsWith('exit '))).toStrictEqual([])
  })

  it('fails the run when a post-generate hook exits non-zero', async () => {
    const lines = await bootstrap({ configs: [withPostGenerate([{ name: 'types', command: `"${node}" -e "process.exit(1)"` }])], rich: true })

    expect(lines.some((line) => line.startsWith('✗ types failed (Hook execute failed: '))).toBe(true)
    expect(lines.some((line) => line.includes('Post-generate command failed: ') && line.includes('KUBB_POST_GENERATE_FAILED'))).toBe(true)
    expect(lines.some((line) => line.includes('✗ Generation failed · 1 error'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })
})

describe('check', () => {
  const roots: Array<string> = []

  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  // Unformatted on purpose: oxfmt rewrites both files, so the bytes on disk differ from what Kubb hands to the storage.
  const writesFiles = defineExtension({
    kind: 'plugin',
    meta: { name: 'writes-files' },
    hooks: {
      async 'kubb:plugins:end'({ config, upsertFile }) {
        for (const [name, source] of [
          ['pet.ts', 'export const pet = {name:"cat",   tags:[1,2]}'],
          ['types/index.ts', 'export type Pet = {name:string}'],
          // Not under `output.path`: a check must compare this one too, not write it.
          ['../client.ts', 'export const client = 1'],
          // Named by its real path, not through `output.path`, the way a plugin with a hard-coded folder does.
          [join(config.root, 'src/gen/fixed.ts'), 'export const fixed = 1'],
        ] as const) {
          await upsertFile(
            ast.factory.createFile({
              path: resolve(config.root, config.output.path, name),
              baseName: name.split('/').pop() as `${string}.ts`,
              sources: [ast.factory.createSource({ nodes: [ast.factory.createText(source)] })],
              imports: [],
              exports: [],
            }),
          )
        }
      },
    },
  })

  function project({ clean = false }: { clean?: boolean } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'kubb-cli-check-'))
    roots.push(root)
    const config = {
      root,
      input: { openapi: '3.0.3', info: { title: 'pets', version: '1' }, paths: {} },
      output: { path: './src/gen', clean, format: 'oxfmt', lint: false },
      adapter: adapterOas(),
      plugins: [writesFiles()],
    } satisfies UserConfig as unknown as Config
    const file = (name: string) => join(root, 'src/gen', name)
    // Every file under the root with its content, which also proves a check writes nothing.
    const snapshot = () =>
      Object.fromEntries(
        readdirSync(root, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => [join(entry.parentPath, entry.name), readFileSync(join(entry.parentPath, entry.name), 'utf8')]),
      )

    return { root, config, file, snapshot }
  }

  async function generated(options?: { clean?: boolean }) {
    const target = project(options)
    await bootstrap({ configs: [target.config] })
    expect(readFileSync(join(target.root, 'kubb-lock.json'), 'utf8')).toContain('"src/gen/pet.ts": {')
    // The formatter ran: the stored bytes are not the ones the plugin produced.
    expect(readFileSync(target.file('pet.ts'), 'utf8')).toContain('name: "cat"')

    return target
  }

  it('exits 0 for formatted output that is up to date, from kubb-lock.json alone', async () => {
    const { config, snapshot } = await generated()
    const before = snapshot()

    const lines = await bootstrap({ configs: [config], check: true, rich: true })

    expect(lines.some((line) => line.includes('✓ 4 files up to date'))).toBe(true)
    // oxfmt rewrote three of the four files, so only the lockfile recognizes them.
    expect(lines.some((line) => line.includes('✓ 4 files up to date · 3 via kubb-lock.json'))).toBe(true)
    expect(lines.some((line) => line.includes('out of date'))).toBe(false)
    expect(lines.some((line) => line.includes('to update them'))).toBe(false)
    expect(lines.filter((line) => line.startsWith('exit '))).toStrictEqual([])
    expect(snapshot()).toStrictEqual(before)
  })

  it('reports formatted output as unchanged in a dry run, from kubb-lock.json alone', async () => {
    const { config, snapshot } = await generated()
    const before = snapshot()

    const lines = await bootstrap({ configs: [config], dryRun: true, rich: true })

    expect(lines.some((line) => line.includes('◇ Dry run: no files would change · 4 unchanged (3 via kubb-lock.json)'))).toBe(true)
    expect(snapshot()).toStrictEqual(before)
  })

  it('exits 1 and lists an edited file as modified, a missing file as added, and leaves the output as it was', async () => {
    const { config, file, snapshot } = await generated()
    writeFileSync(file('pet.ts'), 'export const pet = { name: "dog", tags: [1, 2] };\n')
    rmSync(file('types/index.ts'))
    const before = snapshot()

    const lines = await bootstrap({ configs: [config], check: true, rich: true })

    expect(lines.some((line) => line.includes('✗ 2 files out of date'))).toBe(true)
    expect(lines.some((line) => line.includes('modified  src/gen/pet.ts          +1 −1'))).toBe(true)
    expect(lines.some((line) => line.includes('Run `kubb generate` to update them'))).toBe(true)
    expect(lines.some((line) => line.includes('added     src/gen/types/index.ts  +1 −0'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
    expect(snapshot()).toStrictEqual(before)
  })

  it('lists a file only on disk as deleted when output.clean is on, and ignores it otherwise', async () => {
    const cleaned = await generated({ clean: true })
    writeFileSync(cleaned.file('extra.ts'), 'export {}\n')

    const lines = await bootstrap({ configs: [cleaned.config], check: true, rich: true })

    expect(lines.some((line) => line.includes('✗ 1 file out of date'))).toBe(true)
    expect(lines.some((line) => line.includes('src/gen/fixed.ts  '))).toBe(false)
    expect(lines.some((line) => line.includes('deleted   src/gen/extra.ts  +0 −1'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')

    const kept = await generated()
    writeFileSync(kept.file('extra.ts'), 'export {}\n')

    expect((await bootstrap({ configs: [kept.config], check: true })).filter((line) => line.startsWith('exit '))).toStrictEqual([])
  })

  it('exits 0 when the linter config ignores every path outside src', async () => {
    const target = project()
    // Lints `src/` only: a pass over any folder outside it finds no files and fails.
    writeFileSync(join(target.root, '.oxlintrc.json'), JSON.stringify({ ignorePatterns: ['**/*', '!src/**/*'] }))
    const config = { ...target.config, output: { ...target.config.output, lint: 'oxlint' } } as Config
    await bootstrap({ configs: [config] })
    const before = target.snapshot()

    const lines = await bootstrap({ configs: [config], check: true, rich: true })

    expect(lines.some((line) => line.includes('✓ 4 files up to date'))).toBe(true)
    expect(lines.filter((line) => line.startsWith('exit '))).toStrictEqual([])
    expect(target.snapshot()).toStrictEqual(before)
  })

  it.each([
    [true, '⚠ No readable kubb-lock.json, so a file that `output.format`, `output.lint`, or `output.postGenerate` changed shows as out of date.'],
    [false, 'note: No readable kubb-lock.json, so a file that `output.format`, `output.lint`, or `output.postGenerate` changed shows as out of date.'],
  ])('exits 1 and names kubb-lock.json when formatted output has no lockfile (rich: %s)', async (rich, note) => {
    const { config, root } = await generated()
    rmSync(join(root, 'kubb-lock.json'))

    const lines = await bootstrap({ configs: [config], check: true, rich })

    expect(lines.some((line) => line.includes(note))).toBe(true)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('keeps the missing kubb-lock.json warning out of stdout for the json reporter', async () => {
    const { config, root } = await generated()
    rmSync(join(root, 'kubb-lock.json'))
    using _stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    const lines = await bootstrap({ configs: [config], check: true, reporters: ['json'] })

    expect(lines.some((line) => line.includes('No readable kubb-lock.json found'))).toBe(true)
    expect(lines.stdout.some((line) => line.includes('No readable kubb-lock.json found'))).toBe(false)
  })

  it('generates without writing kubb-lock.json with --no-lockfile', async () => {
    const { config, root, file } = project()

    await bootstrap({ configs: [config], lockfile: false })

    expect(readFileSync(file('pet.ts'), 'utf8')).toContain('name: "cat"')
    expect(existsSync(join(root, 'kubb-lock.json'))).toBe(false)
  })

  it('leaves kubb-lock.json unread in a check with --no-lockfile, and says why formatted output is out of date', async () => {
    const { config } = await generated()

    const lines = await bootstrap({ configs: [config], check: true, lockfile: false, rich: true })

    expect(
      lines.some((line) =>
        line.includes('⚠ --no-lockfile is set, so a file that `output.format`, `output.lint`, or `output.postGenerate` changed shows as out of date.'),
      ),
    ).toBe(true)
    expect(lines.some((line) => line.includes('No readable kubb-lock.json'))).toBe(false)
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('leaves kubb-lock.json unread in a dry run with --no-lockfile', async () => {
    const { config } = await generated()

    const lines = await bootstrap({ configs: [config], dryRun: true, lockfile: false, rich: true })

    expect(lines.some((line) => line.includes('◇ Dry run: no files would change'))).toBe(false)
  })

  describe('reuse', () => {
    const upToDate = (lines: Array<string>) => lines.some((line) => line.includes('up to date (kubb-lock.json) · nothing generated'))

    async function fromSpecFile() {
      const target = project()
      const spec = join(target.root, 'openapi.json')
      writeFileSync(spec, JSON.stringify(target.config.input))
      writeFileSync(join(target.root, 'package.json'), '{}')
      const config = (output: Partial<Config['output']> = {}) =>
        ({ ...target.config, input: spec, adapter: adapterOas(), plugins: [writesFiles()], output: { ...target.config.output, ...output } }) as Config
      await bootstrap({ configs: [config()] })

      return { ...target, config, spec }
    }

    it('skips the build with one line when the config, the spec and the output match kubb-lock.json', async () => {
      const { config, snapshot } = await fromSpecFile()
      const before = snapshot()

      const lines = await bootstrap({ configs: [config()] })

      expect(lines.stdout).toStrictEqual(['✓ kubb generate · up to date (kubb-lock.json) · nothing generated. Pass --force to generate anyway.'])
      expect(snapshot()).toStrictEqual(before)
    })

    it('prints nothing when it skips the build at --silent', async () => {
      const { config } = await fromSpecFile()

      const lines = await bootstrap({ configs: [config()], logLevel: 'silent' })

      expect(lines.stdout).toStrictEqual([])
    })

    it('says it skipped the build in an interactive terminal', async () => {
      const { config } = await fromSpecFile()
      using logStep = vi.spyOn(log, 'logStep')

      await bootstrap({ configs: [config()], rich: true })

      expect(logStep).toHaveBeenCalledWith('kubb-lock.json is up to date, generation is skipped. Use --force to generate anyway.')
    })

    it.each([
      ['--force is passed', () => ({ force: true })],
      ['--no-lockfile is passed', () => ({ lockfile: false })],
      [
        'the spec changed',
        ({ spec }: { spec: string }) => void writeFileSync(spec, JSON.stringify({ openapi: '3.0.3', info: { title: 'pets', version: '2' }, paths: {} })),
      ],
      ['another reporter needs the results', () => ({ reporters: ['cli', 'json'] as Array<'cli' | 'json'> })],
    ])('generates again when %s', async (_name, change) => {
      const target = await fromSpecFile()
      const options = change(target) ?? {}
      // The `json` reporter prints its report to stdout.
      using _stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

      const lines = await bootstrap({ configs: [target.config()], ...options })

      expect(upToDate(lines)).toBe(false)
      expect(readFileSync(target.file('pet.ts'), 'utf8')).toContain('name: "cat"')
    })
  })

  it('prints a hunk for the edited file with --diff', async () => {
    const { config, file } = await generated()
    writeFileSync(file('pet.ts'), 'export const pet = { name: "dog", tags: [1, 2] };\n')

    const lines = await bootstrap({ configs: [config], check: true, diff: true, rich: true })
    const summary = lines.find((line) => line.includes('modified  src/gen/pet.ts'))

    // The hunk sits under its file, without the `=====`, `---`, and `+++` header lines.
    expect(summary).toContain('modified  src/gen/pet.ts  +1 −1\n    @@ -1,1 +1,1 @@')
    expect(summary).not.toContain('=====')
    expect(summary).not.toContain('--- a/src/gen/pet.ts')
    expect(summary).toContain('    -export const pet = { name: "dog", tags: [1, 2] };')
    // No formatter runs in a check, so the new side is the code as Kubb generates it.
    expect(summary).toContain('    +export const pet = {name:"cat",   tags:[1,2]}')
    expect(summary).toContain('Run `kubb generate` to update them.')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('prints the hunks under each file in plain output with --diff', async () => {
    const { config, file } = await generated()
    writeFileSync(file('pet.ts'), 'export const pet = { name: "dog", tags: [1, 2] };\n')

    const lines = await bootstrap({ configs: [config], check: true, diff: true })
    const stdout = lines.stdout.join('\n')

    expect(stdout).toContain('modified  src/gen/pet.ts  +1 -1\n  @@ -1,1 +1,1 @@')
    expect(stdout).toContain('  +export const pet = {name:"cat",   tags:[1,2]}')
    expect(lines.at(-1)).toBe('exit 1')
  })

  it('points to --diff when --check finds stale files', async () => {
    const { config, file } = await generated()
    writeFileSync(file('pet.ts'), 'export const pet = { name: "dog", tags: [1, 2] };\n')

    const lines = await bootstrap({ configs: [config], check: true, rich: true })

    expect(lines.some((line) => line.includes('Run `kubb generate` to update them, or `kubb generate --diff` to see the changes.'))).toBe(true)
    expect(lines.some((line) => line.includes('@@ '))).toBe(false)
  })

  it('ends --diff on up-to-date output with the verdict', async () => {
    const { config } = await generated()

    const lines = await bootstrap({ configs: [config], check: true, diff: true, rich: true })

    expect(lines.some((line) => line.includes('✓ 4 files up to date'))).toBe(true)
    expect(lines.filter((line) => line.startsWith('exit '))).toStrictEqual([])
  })

  it('compares a file a plugin writes outside output.path instead of writing it', async () => {
    const { config, root, snapshot } = await generated()
    rmSync(join(root, 'src/client.ts'))
    const before = snapshot()

    const lines = await bootstrap({ configs: [config], check: true, rich: true })

    expect(lines.some((line) => line.includes('added     src/client.ts  +1 −0'))).toBe(true)
    expect(snapshot()).toStrictEqual(before)
  })

  it('keeps the report of each config when two configs share an output folder', async () => {
    const { config } = await generated()
    using stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await bootstrap({ configs: ['first', 'second'].map((name) => ({ ...config, name })), check: true, reporters: ['json'] })

    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject([
      { name: 'first', check: { changed: false } },
      { name: 'second', check: { changed: false } },
    ])
  })

  it('stops reading keys before it stops the watcher, so a late key cannot queue a build', async () => {
    const target = project()
    const spec = join(target.root, 'openapi.json')
    writeFileSync(spec, JSON.stringify(target.config.input))
    const watched = { ...target.config, input: spec } as Config
    const stdin = Object.assign(new EventEmitter(), { isTTY: true, setRawMode: vi.fn(), resume: vi.fn(), pause: vi.fn(), setEncoding: vi.fn() })
    let listenersAtStop: number | undefined
    using _stdin = vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as unknown as typeof process.stdin)
    using _watcher = vi.spyOn(utils, 'startWatcher').mockResolvedValue(async () => {
      listenersAtStop = stdin.listenerCount('data')
    })
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _rich = useRichOutput()
    using _tty = vi.spyOn(env, 'canUseTTY').mockReturnValue(false)
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(config, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    const running = run({ logLevel: 'info', watch: true, lockfile: true })

    await vi.waitFor(() => expect(stdin.listenerCount('data')).toBe(1), { timeout: 10_000 })
    await vi.waitFor(() => expect(existsSync(target.file('pet.ts'))).toBe(true), { timeout: 10_000 })
    stdin.emit('data', 'q')
    await running

    expect(listenersAtStop).toBe(0)
    expect(process.exitCode).toBeUndefined()
  })

  it('keeps watching until SIGTERM, then drains the json reporter once and exits 143', async () => {
    const target = project()
    const spec = join(target.root, 'openapi.json')
    writeFileSync(spec, JSON.stringify(target.config.input))
    const watched = { ...target.config, input: spec } as Config
    using stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    using _tty = vi.spyOn(env, 'canUseTTY').mockReturnValue(false)
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(config, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    let settled = false
    const running = run({ logLevel: 'info', watch: true, reporters: ['json'], lockfile: true }).finally(() => {
      settled = true
    })

    await vi.waitFor(() => expect(existsSync(target.file('pet.ts'))).toBe(true), { timeout: 10_000 })
    await new Promise((resolve) => setTimeout(resolve, 50))
    // The watcher is still running, so nothing is reported yet.
    expect(settled).toBe(false)
    expect(stdout).not.toHaveBeenCalled()

    process.emit('SIGTERM')
    await running

    expect(process.exitCode).toBe(143)
    process.exitCode = undefined
    expect(stdout).toHaveBeenCalledOnce()
    expect(JSON.parse(String(stdout.mock.calls[0]?.[0]))).toHaveLength(1)
  })

  it('names the watched file once in plain output', async () => {
    const target = project()
    const spec = join(target.root, 'openapi.json')
    writeFileSync(spec, JSON.stringify(target.config.input))
    const watched = { ...target.config, input: spec } as Config
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => void lines.push(String(line)))
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    using _tty = vi.spyOn(env, 'canUseTTY').mockReturnValue(false)
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(config, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    const running = run({ logLevel: 'info', watch: true, lockfile: true })

    await vi.waitFor(() => expect(lines.some((line) => line.startsWith('watching: '))).toBe(true), { timeout: 10_000 })
    process.emit('SIGTERM')
    await running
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
    const report = vi.fn(async () => {})
    using trackRun = vi.spyOn(telemetry, 'trackRun').mockReturnValue(report)
    let rebuilt: Promise<void> | undefined
    // The watcher fires one change right away, so the session builds twice.
    using _watcher = vi.spyOn(utils, 'startWatcher').mockImplementation(async (_paths, rebuild) => {
      rebuilt = rebuild([spec])
      return async () => {}
    })
    using _stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    using _tty = vi.spyOn(env, 'canUseTTY').mockReturnValue(false)
    using _fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
    using _configs = vi.spyOn(config, 'loadConfigs').mockResolvedValue({ configs: [watched], configPath: join(target.root, 'kubb.config.ts') })
    const running = run({ logLevel: 'info', watch: true, reporters: ['json'], lockfile: true })

    await vi.waitFor(() => expect(rebuilt).toBeDefined(), { timeout: 10_000 })
    await rebuilt
    process.emit('SIGTERM')
    await running
    process.exitCode = undefined

    expect(trackRun).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
  })

  it('adds the files and the check outcome to the json report', async () => {
    const { config, file } = await generated()
    writeFileSync(file('pet.ts'), 'export const pet = { name: "dog", tags: [1, 2] };\n')
    using stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true)

    await bootstrap({ configs: [config], check: true, reporters: ['json'] })

    expect(JSON.parse(String(stdout.mock.calls.at(-1)?.[0]))).toMatchObject([
      { check: { changed: true, files: [{ path: 'src/gen/pet.ts', status: 'modified', linesAdded: 1, linesRemoved: 1 }] } },
    ])
  })

  it('exits 2 with KUBB_INVALID_CONFIG for an unknown output.format tool', async () => {
    const { config } = project()
    // A JavaScript config can name a tool the types reject.
    const typo = { ...config, output: { ...config.output, format: 'prettierr' } } as unknown as Config

    const lines = await bootstrap({ configs: [typo], check: true })

    expect(lines.some((line) => line.includes('KUBB_INVALID_CONFIG') && line.includes('"prettierr"'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 2')
  })

  it('exits 2 and writes nothing for a storage other than fs', async () => {
    const { config, root } = project()

    const lines = await bootstrap({ configs: [{ ...config, storage: memoryStorage() } as Config], check: true })

    expect(lines.some((line) => line.includes('--check compares files on disk, but this config uses the "memory" storage.'))).toBe(true)
    expect(lines.at(-1)).toBe('exit 2')
    expect(readdirSync(root)).toStrictEqual([])
  })

  it('exits 2 when generation fails, and when --watch is passed too', async () => {
    const { config } = project()
    const failed = await bootstrap({ configs: [{ ...config, input: './missing.yaml' } as Config], check: true })

    expect(failed.at(-1)).toBe('exit 2')

    using _error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    await run({ logLevel: 'info', watch: true, check: true, lockfile: true })
    expect(exit).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(2)
    process.exitCode = undefined
  })
})
