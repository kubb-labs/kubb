import { stripVTControlCharacters } from 'node:util'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ast } from '@kubb/ast'
import {
  Hookable,
  cliReporter,
  type Config,
  createKubb,
  createReporter,
  Diagnostics,
  fsStorage,
  type GenerationResult,
  jsonReporter,
  type KubbHooks,
  logLevel,
  memoryStorage,
  type ProblemDiagnostic,
  type Storage,
} from '@kubb/core'
import { createMockedPlugin } from '@kubb/core/mocks'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRichLines } from '../__tests__/richLines.ts'
import * as env from '../utils/env.ts'
import * as versions from './versions.ts'
import installReporters from './reporters.ts'
import { createPlainWriter } from './plainWriter.ts'

vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

/**
 * Writes the way `FileManager.write` does: one read of the stored file, skipped under a folder that
 * was just cleaned, decides the write and goes out on `kubb:file:processed`.
 */
async function writeFiles({
  hooks,
  storage,
  entries,
  cleaned,
}: {
  hooks: Hookable<KubbHooks>
  storage: Storage
  entries: ReadonlyArray<readonly [path: string, source: string]>
  cleaned?: string
}) {
  const files = entries.map(([path]) => ast.factory.createFile({ path, baseName: 'example.ts' }))
  const unchanged: Array<string> = []
  await hooks.callHook('kubb:files:processing:start', { files })
  for (const [index, [path, source]] of entries.entries()) {
    const stored = cleaned && path.startsWith(`${cleaned}/`) ? null : await storage.readItem(path)
    if (stored?.trim() === source.trim()) unchanged.push(path)
    else await storage.writeItem(path, source)
    await hooks.callHook('kubb:file:processed', { file: files[index]!, source, stored })
  }
  await hooks.callHook('kubb:files:processing:end', { files, unchanged })
  return files
}

/** Runs one generation over `output` with the `cli` reporter and returns the summary it printed. */
async function summarize({
  root,
  output,
  entries,
  clean = false,
}: {
  root: string
  output: string
  entries: ReadonlyArray<readonly [path: string, source: string]>
  clean?: boolean
}): Promise<string> {
  const storage = fsStorage()
  const config = createKubb({ root, input: './openapi.yaml', output: { path: output, clean }, storage }).config
  const hooks = new Hookable<KubbHooks>()
  const lines: Array<string> = []
  installReporters({ hooks, logLevel: logLevel.info, reporters: [cliReporter], writer: createRichLines((line) => lines.push(line)) })
  await hooks.callHook('kubb:generation:start', { config })
  await hooks.callHook('kubb:plugins:end', { config, files: [], upsertFile: () => {} })
  if (clean) await storage.empty(output)
  const files = await writeFiles({ hooks, storage, entries, cleaned: clean ? output : undefined })
  await hooks.callHook('kubb:generation:end', { config, storage, filesCreated: files.length, status: 'success', hrStart: process.hrtime() })
  return stripVTControlCharacters(lines.join('\n'))
}

describe('installReporters', () => {
  it('attributes each file to its first plugin for every reporter and resets between configs', async () => {
    const hooks = new Hookable<KubbHooks>()
    const results: Array<{ name: string; files: GenerationResult['pluginFiles'] }> = []
    const drained: Array<string> = []
    const reporters = ['first', 'second', 'withoutFiles'].map((name) =>
      createReporter({
        name,
        needsPluginFiles: name !== 'withoutFiles',
        report(result) {
          results.push({ name, files: result.pluginFiles })
        },
        drain() {
          drained.push(name)
        },
      }),
    )
    installReporters({ hooks, logLevel: logLevel.info, reporters })
    const file = ast.factory.createFile({ path: '/gen/shared.ts', baseName: 'shared.ts' })
    for (const name of ['one', 'two']) {
      const kubb = createKubb({ name, root: '/tmp', input: './spec.yaml', output: { path: './gen' }, storage: memoryStorage() })
      const config = kubb.config
      const plugin = createMockedPlugin({ name: `plugin-${name}`, options: { output: { path: './gen' }, exclude: [], override: [] } })
      const completion = { config, plugin, files: [file], upsertFile: vi.fn(), duration: 0, success: true }
      await hooks.callHook('kubb:generation:start', { config })
      await hooks.callHook('kubb:plugin:end', completion)
      await hooks.callHook('kubb:plugin:end', { ...completion, plugin: { ...plugin, name: 'duplicate' } })
      await hooks.callHook('kubb:generation:end', { config, storage: memoryStorage(), filesCreated: 1 })
    }
    await hooks.callHook('kubb:lifecycle:end')

    expect(results).toStrictEqual([
      { name: 'first', files: [{ plugin: 'plugin-one', files: ['/gen/shared.ts'] }] },
      { name: 'second', files: [{ plugin: 'plugin-one', files: ['/gen/shared.ts'] }] },
      { name: 'withoutFiles', files: undefined },
      { name: 'first', files: [{ plugin: 'plugin-two', files: ['/gen/shared.ts'] }] },
      { name: 'second', files: [{ plugin: 'plugin-two', files: ['/gen/shared.ts'] }] },
      { name: 'withoutFiles', files: undefined },
    ])
    expect(drained).toStrictEqual(['first', 'second', 'withoutFiles'])
  })

  it('drops the reports of an earlier run that never drained when a new lifecycle starts', async () => {
    const hooks = new Hookable<KubbHooks>()
    const drained: Array<Array<string | undefined>> = []
    const reporter = createReporter({ name: 'names', report: (result) => result.config.name, drain: (_context, reports) => void drained.push(reports) })
    installReporters({ hooks, logLevel: logLevel.info, reporters: [reporter] })
    for (const name of ['aborted', 'next']) {
      const { config } = createKubb({ name, root: '/tmp', input: './spec.yaml', output: { path: './gen' }, storage: memoryStorage() })
      await hooks.callHook('kubb:lifecycle:start', { version: '0.0.0' })
      await hooks.callHook('kubb:generation:start', { config })
      await hooks.callHook('kubb:generation:end', { config, storage: memoryStorage(), filesCreated: 0 })
    }
    await hooks.callHook('kubb:lifecycle:end')

    expect(drained).toStrictEqual([['next']])
  })

  it.each([false, true])('reports content changes across cleaning, including plugin output outside the main folder (dry run: %s)', async (dryRun) => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-summary-report-'))
    try {
      const output = join(root, 'gen')
      await mkdir(output)
      const pet = join(output, 'pet.ts'),
        same = join(output, 'same.ts'),
        stale = join(output, 'stale.ts'),
        added = join(output, 'new.ts'),
        outside = join(root, 'outside.ts')
      await Promise.all(
        [
          [pet, 'old'],
          [same, 'same'],
          [stale, 'gone'],
          [outside, 'before'],
        ].map(([path, value]) => writeFile(path!, value!)),
      )
      const storage = dryRun ? memoryStorage() : fsStorage()
      const config = createKubb({ root, input: './openapi.yaml', output: { path: output, clean: true }, storage }).config
      const hooks = new Hookable<KubbHooks>()
      const lines: Array<string> = []
      const reports: Array<GenerationResult> = []
      installReporters({
        hooks,
        logLevel: logLevel.info,
        reporters: [cliReporter, createReporter({ name: 'custom', report: (result) => void reports.push(result) })],
        dryRun,
        writer: createRichLines((line) => lines.push(line)),
      })
      await hooks.callHook('kubb:generation:start', { config })
      await hooks.callHook('kubb:plugins:end', { config, files: [], upsertFile: () => {} })
      if (!dryRun) await storage.empty(output)
      const files = await writeFiles({
        hooks,
        storage,
        entries: [
          [pet, 'new'],
          [same, 'same'],
          [added, 'fresh'],
          [outside, 'after'],
        ],
        cleaned: dryRun ? undefined : output,
      })
      await hooks.callHook('kubb:generation:end', { config, storage, filesCreated: files.length, status: 'success', hrStart: process.hrtime() })
      const text = stripVTControlCharacters(lines.join('\n'))
      // A deletion is a change too, so four files change.
      expect(text).toContain(dryRun ? '◇ Dry run: 4 files would change · 1 unchanged' : '✓ Generated 4 files · 1 unchanged')
      expect(text).toContain('1 added · 2 modified · 1 deleted · +3 −3')
      expect(reports).toHaveLength(1)
      expect(reports[0]).toMatchObject({ filesCreated: files.length, filesUnchanged: 0 })
      expect(reports[0]?.fileChanges).toBeUndefined()
      if (dryRun) {
        expect(text).toContain('Nothing was written.')
        expect(await readFile(stale, 'utf8')).toBe('gone')
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('counts an unchanged rerun, an edited file, and a file clean deletes from the stored text the write reads', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kubb-summary-live-'))
    try {
      const output = join(root, 'gen')
      const pet = join(output, 'pet.ts'),
        tag = join(output, 'nested/tag.ts'),
        stale = join(output, 'stale.ts')
      const entries = [
        [pet, 'a\nb\nc'],
        [tag, 'tag'],
        [stale, 'x\ny'],
      ] as const
      await summarize({ root, output, entries })

      const unchanged = await summarize({ root, output, entries })
      expect(unchanged).toContain('✓ Already up to date · 3 unchanged')
      expect(unchanged).not.toContain('modified')

      await writeFile(pet, 'a\nb\nc\n// edited by hand\n')
      const edited = await summarize({ root, output, entries })
      expect(edited).toContain('  1 modified · +0 −1')

      const cleaned = await summarize({
        root,
        output,
        clean: true,
        entries: [
          [pet, 'a\nB\nc\nd'],
          [tag, 'tag'],
        ],
      })
      expect(cleaned).toContain('✓ Generated 2 files · 1 unchanged')
      expect(cleaned).toContain('  1 modified · 1 deleted · +2 −3')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it.each([
    ['rich', createRichLines, true],
    ['plain', createPlainWriter, false],
  ] as const)('shows the write progress, naming each file, only in %s output', async (_mode, createWriter, shown) => {
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    installReporters({ hooks, logLevel: logLevel.info, reporters: [cliReporter], writer: createWriter((line) => lines.push(line)) })
    const config = createKubb({ root: '/tmp', input: './spec.yaml', output: { path: './gen' }, storage: memoryStorage() }).config
    const files = (['a.ts', 'b.ts'] as const).map((name) => ast.factory.createFile({ path: `/tmp/gen/${name}`, baseName: name }))
    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:files:processing:start', { files })
    await hooks.callHook('kubb:files:processing:update', {
      files: files.map((file, index) => ({ file, config, processed: index + 1, total: 2, percentage: 50 * (index + 1) })),
    })
    await hooks.callHook('kubb:files:processing:end', { files, unchanged: [] })

    const text = stripVTControlCharacters(lines.join('\n'))
    expect(text.includes('Generating 2 files')).toBe(shown)
    expect(text.includes('Generating gen/a.ts')).toBe(shown)
    expect(text.includes('Generated 2 files in memory')).toBe(shown)
  })

  describe('changed files', () => {
    let root: string | undefined
    afterEach(async () => {
      if (root) await rm(root, { recursive: true, force: true })
      root = undefined
    })

    // Generates an edited `pet.ts` and a new `tag.ts` with `reporter` installed, and returns what it wrote to stdout. `plain`
    // draws through the plain writer.
    async function generateWith({ reporter, plain = false }: { reporter: typeof jsonReporter; plain?: boolean }): Promise<string> {
      root = await mkdtemp(join(tmpdir(), 'kubb-changed-files-'))
      const writes: Array<string> = []
      using _write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
        writes.push(String(chunk))
        return true
      })
      const output = join(root, 'gen')
      const pet = join(output, 'pet.ts')
      const tag = join(output, 'tag.ts')
      await mkdir(output, { recursive: true })
      await writeFile(pet, 'a\nb')
      const storage = fsStorage()
      const config = createKubb({ root, input: './openapi.yaml', output: { path: output }, storage }).config
      const hooks = new Hookable<KubbHooks>()
      const writer = plain ? createPlainWriter((line) => writes.push(`${line}\n`)) : undefined
      installReporters({ hooks, logLevel: logLevel.info, reporters: [reporter], writer })
      await hooks.callHook('kubb:generation:start', { config })
      await hooks.callHook('kubb:plugins:end', { config, files: [], upsertFile: () => {} })
      const files = await writeFiles({
        hooks,
        storage,
        entries: [
          [pet, 'a\nB\nc'],
          [tag, 'tag'],
        ],
      })
      await hooks.callHook('kubb:generation:end', { config, storage, filesCreated: files.length, status: 'success', hrStart: process.hrtime() })
      await hooks.callHook('kubb:lifecycle:end')
      return writes.join('')
    }

    it('hands the json reporter each changed file with its status and line counts', async () => {
      const text = await generateWith({ reporter: jsonReporter })

      expect((JSON.parse(text) as Array<{ files: unknown }>)[0]?.files).toStrictEqual([
        { path: 'gen/pet.ts', status: 'modified', additions: 2, deletions: 1 },
        { path: 'gen/tag.ts', status: 'added', additions: 1, deletions: 0 },
      ])
    })

    it('hands the plain summary each changed file with its status and line counts', async () => {
      const text = await generateWith({ reporter: cliReporter, plain: true })

      expect(text).toMatch(/^✓ kubb generate · 2 files changed · \+3 -1/)
      expect(text).toContain('modified  gen/pet.ts  +2 -1')
      expect(text).toContain('added     gen/tag.ts  +1 -0')
    })
  })

  it('drops cli next to json, which owns stdout', async () => {
    const hooks = new Hookable<KubbHooks>()
    const called: Array<string> = []
    const spied = [cliReporter, jsonReporter].map((reporter) => ({ ...reporter, report: async () => void called.push(reporter.name) }))

    installReporters({ hooks, logLevel: logLevel.info, reporters: spied, writer: createPlainWriter(() => {}) })
    await hooks.callHook('kubb:generation:end', {
      config: { root: '/tmp', output: { path: 'gen' }, plugins: [] } as unknown as Config,
      storage: memoryStorage(),
      filesCreated: 0,
      status: 'success',
      hrStart: process.hrtime(),
    })

    expect(called).toStrictEqual(['json'])
  })

  it('lets json own stdout without installing the live logger when json is selected', async () => {
    const hooks = new Hookable<KubbHooks>()

    installReporters({ hooks, logLevel: logLevel.info, reporters: [jsonReporter] })

    expect(hooks.listenerCount('kubb:hook:line')).toBe(0)
    expect(hooks.listenerCount('kubb:command:line')).toBe(0)
    expect(hooks.listenerCount('kubb:generation:end')).toBeGreaterThan(0)
  })

  it('holds the json output until lifecycle end, then writes one array for every config', async () => {
    const hooks = new Hookable<KubbHooks>()
    const writes: Array<string> = []
    using _write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk))
      return true
    })

    installReporters({ hooks, logLevel: logLevel.info, reporters: [jsonReporter] })

    await hooks.callHook('kubb:generation:end', {
      config: { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config,
      storage: {} as Storage,
      diagnostics: [{ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet', plugin: '@kubb/plugin-zod' }],
      filesCreated: 3,
      status: 'failed',
      hrStart: process.hrtime(),
    })
    await hooks.callHook('kubb:generation:end', {
      config: { name: 'orders', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config,
      storage: {} as Storage,
      diagnostics: [],
      filesCreated: 5,
      status: 'success',
      hrStart: process.hrtime(),
    })
    expect(writes).toStrictEqual([])

    await hooks.callHook('kubb:lifecycle:end')

    expect(writes).toHaveLength(1)
    const reports = JSON.parse(writes[0]!) as Array<unknown>
    expect(reports).toHaveLength(2)
    expect(reports[0]).toMatchObject({ name: 'petstore', status: 'failed', counts: { errors: 1 } })
    expect(reports[1]).toMatchObject({ name: 'orders', status: 'success' })
  })

  /** A usable terminal outside CI, so only the agent decides which logger `isRichOutput` picks. */
  function withInteractiveStdout(): Disposable {
    const { isTTY, columns } = process.stdout
    Object.defineProperty(process.stdout, 'isTTY', { value: true, writable: true, configurable: true })
    Object.defineProperty(process.stdout, 'columns', { value: 80, writable: true, configurable: true })
    vi.stubEnv('CI', '')
    vi.stubEnv('GITHUB_ACTIONS', '')

    return {
      [Symbol.dispose]() {
        Object.defineProperty(process.stdout, 'isTTY', { value: isTTY, writable: true, configurable: true })
        Object.defineProperty(process.stdout, 'columns', { value: columns, writable: true, configurable: true })
        vi.unstubAllEnvs()
      },
    }
  }

  /**
   * Runs one config and returns what reached `console.log`. Only the plain logger writes there: clack draws straight
   * to the stream. Colors are stripped, since the stubbed terminal makes `styleText` emit them.
   */
  async function renderRun() {
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => void lines.push(stripVTControlCharacters(String(line))))
    const config = { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [], storage: memoryStorage() } as unknown as Config

    installReporters({ hooks, logLevel: logLevel.info, reporters: [cliReporter] })
    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:generation:end', { config, storage: memoryStorage(), filesCreated: 0, status: 'success', hrStart: process.hrtime() })

    return lines
  }

  it.each([
    { agentName: 'claude', plain: true, label: 'an AI agent is detected' },
    { agentName: undefined, plain: false, label: 'no AI agent is detected' },
  ])('installs the plain logger: $plain when a TTY is available and $label', async ({ agentName, plain }) => {
    using _stdout = withInteractiveStdout()
    using _agent = vi.mocked(getAgentProfile).mockReturnValue({ isAgent: Boolean(agentName), name: agentName })

    expect((await renderRun()).some((line) => line.startsWith('✓ kubb generate'))).toBe(plain)
  })

  it('prints the problems of a config that never ended before its group closes', async () => {
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    const writer = createRichLines((line) => lines.push(line))
    installReporters({ hooks, logLevel: logLevel.info, reporters: [cliReporter], writer })
    const config = (name: string) => ({ name, root: '/tmp', output: { path: 'src/gen' }, plugins: [], storage: memoryStorage() }) as unknown as Config

    await hooks.callHook('kubb:generation:start', { config: config('first') })
    await hooks.callHook('kubb:diagnostic', { diagnostic: { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' } })
    await hooks.callHook('kubb:generation:start', { config: config('second') })

    const problemAt = lines.findIndex((line) => line.includes('missing Pet'))
    expect(problemAt).toBeGreaterThan(-1)
    expect(problemAt).toBeLessThan(lines.findIndex((line) => line.includes('Generation failed')))
  })
})

describe('plain output', () => {
  const problem = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' } as const

  function plainConfig(name: string): Config {
    return { name, root: '/tmp', output: { path: 'src/gen' }, plugins: [], storage: memoryStorage() } as unknown as Config
  }

  /** Installs the `cli` reporter with the plain writer, and returns the blocks it printed. */
  function installPlain() {
    const hooks = new Hookable<KubbHooks>()
    const blocks: Array<string> = []
    installReporters({ hooks, logLevel: logLevel.info, reporters: [cliReporter], writer: createPlainWriter((block) => blocks.push(block)) })

    return { hooks, blocks }
  }

  async function end({ hooks, config, diagnostics = [] }: { hooks: Hookable<KubbHooks>; config: Config; diagnostics?: Array<ProblemDiagnostic> }) {
    await hooks.callHook('kubb:generation:end', {
      config,
      storage: memoryStorage(),
      diagnostics: [...diagnostics],
      filesCreated: 0,
      status: diagnostics.length ? 'failed' : 'success',
      hrStart: process.hrtime(),
    })
  }

  it('prints only the summary, without the group, steps, or progress', async () => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:plugins:end', { config, files: [], upsertFile: () => {} })
    await hooks.callHook('kubb:info', { message: 'Auto-detected formatter' })
    await end({ hooks, config })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[0]).toContain('config: petstore')
  })

  it('prints a problem from inside a build once, in the summary after the headline', async () => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:diagnostic', { diagnostic: problem })
    await end({ hooks, config, diagnostics: [problem] })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(blocks[0]?.match(/error KUBB_REF_NOT_FOUND/g)).toHaveLength(1)
  })

  it('prints an error the summary does not list after it, such as one a plugin emitted on its hooks', async () => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:error', { error: new Error('plugin failure') })
    await end({ hooks, config })

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[1]).toMatch(/^\nerror KUBB_UNKNOWN: plugin failure/)
  })

  it.each([
    ['as its cause', Diagnostics.from(new Error('setup failed'))],
    ['wrapped', { ...Diagnostics.from(new Error('setup failed')), help: 'Check the setup.' }],
  ])('prints an error the summary lists once when the hooks got it %s', async (_label, diagnostic) => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await Diagnostics.emit(hooks, diagnostic)
    await end({ hooks, config, diagnostics: [diagnostic] })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.match(/^error KUBB_UNKNOWN/gm)).toHaveLength(1)
  })

  it('prints a problem from a config that never ended under a failed verdict before the next config starts', async () => {
    const { hooks, blocks } = installPlain()

    await hooks.callHook('kubb:generation:start', { config: plainConfig('first') })
    await hooks.callHook('kubb:error', { error: new Error('parser crashed') })
    await hooks.callHook('kubb:generation:start', { config: plainConfig('second') })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed\nconfig: first\n\nerror \w+: parser crashed/)
  })

  it('prints the problems of a config whose summary never rendered at the end of the run', async () => {
    const hooks = new Hookable<KubbHooks>()
    const blocks: Array<string> = []
    const failing = createReporter({
      name: 'file',
      report() {
        throw new Error('disk full')
      },
    })
    installReporters({ hooks, logLevel: logLevel.info, reporters: [failing, cliReporter], writer: createPlainWriter((block) => blocks.push(block)) })
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:diagnostic', { diagnostic: problem })
    await expect(end({ hooks, config, diagnostics: [problem] })).rejects.toThrow()
    await hooks.callHook('kubb:lifecycle:end')

    expect(blocks).toStrictEqual([expect.stringMatching(/^✗ kubb generate failed\nconfig: petstore\n\nerror KUBB_REF_NOT_FOUND: missing Pet/)])
  })

  it('prints the warnings of a build after its summary, without color', async () => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:warn', { message: 'Prettier not found' })
    await end({ hooks, config })

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[1]).toBe('\n⚠ Prettier not found')
  })

  it('prints only the output of a failed command, after the summary', async () => {
    const { hooks, blocks } = installPlain()
    const config = plainConfig('petstore')

    await hooks.callHook('kubb:generation:start', { config })
    await hooks.callHook('kubb:command:start', { id: '1', command: 'prettier', args: ['--write'] })
    await hooks.callHook('kubb:command:end', { id: '1', command: 'prettier', args: ['--write'], success: true, error: null })
    await hooks.callHook('kubb:command:start', { id: '2', command: 'oxlint' })
    await hooks.callHook('kubb:command:end', {
      id: '2',
      command: 'oxlint',
      success: false,
      error: new Error('exit 1'),
      stdout: '\nsrc/gen/pet.ts: unused import\n',
    })
    await end({ hooks, config })

    expect(blocks).toHaveLength(2)
    expect(blocks[1]).toBe('\noutput of `oxlint`:\n  src/gen/pet.ts: unused import')
  })

  it('prints a problem outside a build as it comes', async () => {
    const { hooks, blocks } = installPlain()

    await hooks.callHook('kubb:diagnostic', { diagnostic: problem })

    expect(blocks).toStrictEqual([expect.stringMatching(/^error KUBB_REF_NOT_FOUND: missing Pet/)])
  })

  it('leaves out the update notice', async () => {
    const { hooks, blocks } = installPlain()

    await hooks.callHook('kubb:diagnostic', { diagnostic: Diagnostics.update({ currentVersion: '5.0.0', latestVersion: '5.1.0' }) })

    expect(blocks).toStrictEqual([])
  })

  it('separates the summaries of several configs with a blank line', async () => {
    const { hooks, blocks } = installPlain()

    for (const name of ['first', 'second']) {
      const config = plainConfig(name)
      await hooks.callHook('kubb:generation:start', { config })
      await end({ hooks, config })
    }

    expect(blocks.map((block) => block.startsWith('\n'))).toStrictEqual([false, true])
  })
})

describe('studio session events', () => {
  /**
   * A `kubb studio` connection emits `studio:*` on the same emitter as its generations, so the
   * loggers `kubb generate` installs render the whole command. Non-TTY here, so the plain writer
   * answers and the output is plain text.
   */
  async function render(emit: (hooks: Hookable<KubbHooks>) => Promise<void> | void, level: number = logLevel.info) {
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(String(line)))

    installReporters({ hooks, logLevel: level, reporters: [cliReporter] })
    await emit(hooks)

    return lines
  }

  it('reports the connection, a command, a retry, a refused permission, and a takeover, in order', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 5, 2) })
    const lines = await render(async (hooks) => {
      await hooks.callHook('studio:connected', {
        url: 'http://localhost:3000',
        versions: { studio: '5.1.0', kubb: '5.0.6', runner: '5.0.6' },
        runner: { slug: 'brave-otter' },
        studioVersion: '5.1.0',
      })
      await hooks.callHook('studio:command', { command: 'saveConfig', info: 'applied 2/3 edits to kubb.config.ts' })
      await hooks.callHook('studio:reconnecting', { delayMs: 30_000 })
      await hooks.callHook('studio:warn', { message: 'Ignored save: editing kubb.config.ts was not granted', permission: 'allowConfigEdit' })
      await hooks.callHook('studio:disconnected', { code: 4002, reason: '' })
      await hooks.callHook('studio:disconnected', { code: 4004, reason: '' })
    })

    expect(lines).toStrictEqual([
      '✓ Connected to http://localhost:3000 · v5.0.6 · Studio v5.1.0',
      '14:05:02  saveConfig ✓ (applied 2/3 edits to kubb.config.ts)',
      'Retrying connection to Kubb Studio in 30s',
      '⚠ Ignored save: editing kubb.config.ts was not granted; pass --allow-config-edit to allow it',
      '⚠ Another process connected to Kubb Studio as this runner, so this one stopped',
      '⚠ Stopped from Kubb Studio. The pairing stays, so `kubb studio start` connects again',
    ])
    vi.useRealTimers()
  })

  it('logs a generate run with who asked, its file count and duration, and a failed one with its errors', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 9, 13) })
    const lines = await render(async (hooks) => {
      await hooks.callHook('studio:connected', {
        url: 'http://localhost:3000',
        versions: { studio: '5.1.0', kubb: '5.0.6', runner: '5.0.6' },
        runner: { slug: 'brave-otter' },
        studioVersion: '5.1.0',
      })
      const generation = {
        config: { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}] } as unknown as Config,
        storage: {} as Storage,
        hrStart: process.hrtime(),
      }
      await hooks.callHook('kubb:generation:end', { ...generation, diagnostics: [], filesCreated: 122, status: 'success' })
      await hooks.callHook('studio:command', { command: 'generate', info: '3 plugins, in memory', requestedBy: 'Stijn' })
      await hooks.callHook('kubb:generation:end', {
        ...generation,
        diagnostics: [{ code: 'KUBB_UNKNOWN', severity: 'error', message: 'Broken spec' }],
        filesCreated: 0,
        status: 'failed',
      })
      await hooks.callHook('studio:command', { command: 'generate', info: 'Broken spec', requestedBy: 'Ana', failed: true })
      await hooks.callHook('studio:command', { command: 'saveConfig', info: 'applied 1/1 edits to kubb.config.ts', requestedBy: 'Stijn Van Hulle-Peeters' })
    })
    vi.useRealTimers()

    expect(lines).toContainEqual(expect.stringMatching(/^14:09:13 {2}generate {3}by Stijn {9}✓ 122 files in \S+ \(3 plugins, in memory\)$/))
    expect(lines).toContain('14:09:13  generate   by Ana           ✖ 1 error, see Studio')
    expect(lines).toContain('14:09:13  saveConfig by Stijn Van Hulle-Peeters ✓ (applied 1/1 edits to kubb.config.ts)')
  })

  it('prints each run in full before its line, and reads the versions again after a command', async () => {
    using readVersions = vi.spyOn(versions, 'readVersions').mockResolvedValue({ kubb: '5.0.6', packages: {} })
    const storage = memoryStorage()
    const config = { name: 'petstore', root: '/tmp', output: { path: 'src/gen' }, plugins: [{}], storage } as unknown as Config
    const lines = await render(async (hooks) => {
      for (const info of ['first', 'second']) {
        await hooks.callHook('kubb:generation:start', { config })
        await hooks.callHook('kubb:generation:end', { config, storage, diagnostics: [], filesCreated: 2, status: 'success' })
        await hooks.callHook('studio:command', { command: 'generate', info })
      }
    })

    expect(readVersions).toHaveBeenCalledTimes(2)
    const summary = lines.findIndex((line) => line.includes('✓ kubb generate'))
    expect(lines[summary]).toContain('versions: kubb 5.0.6')
    expect(lines[summary + 1]).toMatch(/generate .*\(first\)$/)
  })

  it('drops everything but errors at silent', async () => {
    const lines = await render(async (hooks) => {
      await hooks.callHook('studio:disconnected', { code: 1006, reason: '' })
      await hooks.callHook('studio:warn', { message: 'Ignored save' })
      // A failure stays visible, or the command exits without saying why.
      await hooks.callHook('studio:error', { error: new Error('token revoked') })
    }, logLevel.silent)

    expect(lines).toStrictEqual(['✗ token revoked'])
  })
})
