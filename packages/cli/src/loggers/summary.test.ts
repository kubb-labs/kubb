import { stripVTControlCharacters } from 'node:util'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ast } from '@kubb/ast'
import { emptyDir, readIfExists, write as writeFileChanged } from '@internals/utils'
import { Hookable, type Config, createKubb, Diagnostics, type KubbEvent, type KubbHooks } from '@kubb/core'
import type { RunnerEvent, StudioEvent, StudioEventPayloads } from '@kubb/studio'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { logLevel } from '@internals/shared'
import { createEventFeed, type EventFeed } from '../__tests__/eventFeed.ts'
import { createRichLines } from '../__tests__/richLines.ts'
import * as env from '../utils/env.ts'
import * as versions from './versions.ts'
import { installSummary } from './summary.ts'
import { createPlainWriter } from './plainWriter.ts'

type SendStudio = <TType extends keyof StudioEventPayloads>(type: TType, data: StudioEventPayloads[TType]) => Promise<void>

vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

/**
 * Generates `entries` the way core does, and pushes the events into `push`. `FileManager.write` reads the file on disk
 * once, skipped under a folder that was just cleaned, which decides the write and goes out on `kubb:file:processed`.
 * With `output.write: false` it touches no file.
 */
async function generateFiles({
  hooks,
  config,
  push,
  entries,
}: {
  hooks: Hookable<KubbHooks>
  config: Config
  push: (event: KubbEvent) => Promise<void>
  entries: ReadonlyArray<readonly [path: string, source: string]>
}): Promise<void> {
  const { path: output, clean, write = true } = config.output
  const cleaned = write && clean
  const files = entries.map(([path]) => ast.factory.createFile({ path, baseName: 'example.ts' }))
  const feed = createEventFeed(push)

  await feed.start(config)
  await hooks.callHook('kubb:plugins:end', { config, files })
  if (cleaned) await emptyDir(output)
  for (const [index, [path, source]] of entries.entries()) {
    const stored = !write || (cleaned && path.startsWith(`${output}/`)) ? null : await readIfExists(path)
    if (write && stored?.trim() !== source.trim()) await writeFileChanged(path, source)
    await hooks.callHook('kubb:file:processed', { file: files[index]!, source, stored })
  }
  await feed.end({ fileCount: files.length })
}

/** Runs one generation over `output` and returns the summary it printed. */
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
  const config = createKubb({ root, input: './openapi.yaml', output: { path: output, clean } }).config
  const hooks = new Hookable<KubbHooks>()
  const lines: Array<string> = []
  const summary = installSummary({ hooks, logLevel: logLevel.info, writer: createRichLines((line) => lines.push(line)) })
  await generateFiles({ hooks, config, push: (event) => summary.push(event), entries })
  return stripVTControlCharacters(lines.join('\n'))
}

describe('installSummary', () => {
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
      const config = createKubb({ root, input: './openapi.yaml', output: { path: output, clean: true, write: !dryRun } }).config
      const hooks = new Hookable<KubbHooks>()
      const lines: Array<string> = []
      const summary = installSummary({
        hooks,
        logLevel: logLevel.info,
        dryRun,
        writer: createRichLines((line) => lines.push(line)),
      })
      await generateFiles({
        hooks,
        config,
        push: (event) => summary.push(event),
        entries: [
          [pet, 'new'],
          [same, 'same'],
          [added, 'fresh'],
          [outside, 'after'],
        ],
      })
      const text = stripVTControlCharacters(lines.join('\n'))
      // A deletion is a change too, so four files change.
      expect(text).toContain(dryRun ? '◇ Dry run: 4 files would change · 1 unchanged' : '✓ Generated 4 files · 1 unchanged')
      expect(text).toContain('1 added · 2 modified · 1 deleted · +3 −3')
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
  ] as const)('shows the write count while files are written, only in %s output', async (_mode, createWriter, shown) => {
    const lines: Array<string> = []
    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info, writer: createWriter((line) => lines.push(line)) })
    const config = createKubb({ root: '/tmp', input: './spec.yaml', output: { path: './gen', write: false } }).config
    const { start, send } = createEventFeed((event) => summary.push(event))
    await start(config)
    await send({ type: 'kubb:step:start', data: { step: 'files', total: 2 } })
    await send({ type: 'kubb:step:progress', data: { step: 'files', completed: 2, total: 2, items: ['gen/a.ts', 'gen/b.ts'] } })
    await send({ type: 'kubb:step:end', data: { step: 'files', total: 2, unchanged: 0 } })

    const text = stripVTControlCharacters(lines.join('\n'))
    expect(text.includes('Writing files  0/2')).toBe(shown)
    expect(text.includes('Wrote 2 files')).toBe(shown)
  })

  describe('changed files', () => {
    let root: string | undefined
    afterEach(async () => {
      if (root) await rm(root, { recursive: true, force: true })
      root = undefined
    })

    // Generates an edited `pet.ts` and a new `tag.ts`, and returns what the plain writer printed.
    async function generatePlain(): Promise<string> {
      root = await mkdtemp(join(tmpdir(), 'kubb-changed-files-'))
      const writes: Array<string> = []
      const output = join(root, 'gen')
      const pet = join(output, 'pet.ts')
      const tag = join(output, 'tag.ts')
      await mkdir(output, { recursive: true })
      await writeFile(pet, 'a\nb')
      const config = createKubb({ root, input: './openapi.yaml', output: { path: output } }).config
      const hooks = new Hookable<KubbHooks>()
      const summary = installSummary({ hooks, logLevel: logLevel.info, writer: createPlainWriter((line) => writes.push(`${line}\n`)) })
      await generateFiles({
        hooks,
        config,
        push: (event) => summary.push(event),
        entries: [
          [pet, 'a\nB\nc'],
          [tag, 'tag'],
        ],
      })
      await summary.close()
      return writes.join('')
    }

    it('hands the plain summary each changed file with its status and line counts', async () => {
      const text = await generatePlain()

      expect(text).toMatch(/^✓ kubb generate · 2 files changed · \+3 -1/)
      expect(text).toContain('modified  gen/pet.ts  +2 -1')
      expect(text).toContain('added     gen/tag.ts  +1 -0')
    })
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
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line = '') => void lines.push(stripVTControlCharacters(String(line))))
    const config = { name: 'petstore', root: '/tmp', output: { path: 'src/gen', write: false }, plugins: [] } as unknown as Config

    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info })
    const { start, end } = createEventFeed((event) => summary.push(event))
    await start(config)
    await end()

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
    const lines: Array<string> = []
    const writer = createRichLines((line) => lines.push(line))
    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info, writer })
    const { start, report } = createEventFeed((event) => summary.push(event))
    const config = (name: string) => ({ name, root: '/tmp', output: { path: 'src/gen', write: false }, plugins: [] }) as unknown as Config

    await start(config('first'))
    await report({ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' })
    await start(config('second'))

    const problemAt = lines.findIndex((line) => line.includes('missing Pet'))
    expect(problemAt).toBeGreaterThan(-1)
    expect(problemAt).toBeLessThan(lines.findIndex((line) => line.includes('Generation failed')))
  })
})

describe('plain output', () => {
  const problem = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' } as const

  function plainConfig(name: string): Config {
    return { name, root: '/tmp', output: { path: 'src/gen', write: false }, plugins: [] } as unknown as Config
  }

  /** Installs the summary with the plain writer, and returns the feed of its events and the blocks it printed. */
  function installPlain() {
    const blocks: Array<string> = []
    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info, writer: createPlainWriter((block) => blocks.push(block)) })

    return { ...createEventFeed((event) => summary.push(event)), blocks }
  }

  it('prints only the summary, without the group, steps, or progress', async () => {
    const { start, send, end, blocks } = installPlain()

    await start(plainConfig('petstore'))
    await send({ type: 'kubb:message', data: { level: 'info', message: 'Auto-detected formatter' } })
    await end()

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[0]).toContain('config: petstore')
  })

  it('prints a problem from inside a build once, in the summary after the headline', async () => {
    const { start, report, end, blocks } = installPlain()

    await start(plainConfig('petstore'))
    await report(problem)
    await end({ errors: 1 })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(blocks[0]?.match(/error KUBB_REF_NOT_FOUND/g)).toHaveLength(1)
  })

  it.each([
    ['as its cause', Diagnostics.from(new Error('setup failed'))],
    ['wrapped', { ...Diagnostics.from(new Error('setup failed')), help: 'Check the setup.' }],
  ])('prints an uncoded error once, in the summary, when the run got it %s', async (_label, diagnostic) => {
    const { run, start, end, blocks } = installPlain()

    await start(plainConfig('petstore'))
    Diagnostics.emit(run, diagnostic)
    await end({ errors: 1 })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.match(/^error KUBB_UNKNOWN/gm)).toHaveLength(1)
  })

  it('prints a problem from a config that never ended under a failed verdict before the next config starts', async () => {
    const { run, start, blocks } = installPlain()

    await start(plainConfig('first'))
    Diagnostics.emit(run, new Error('plugin crashed'))
    await start(plainConfig('second'))

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed\nconfig: first\n\nerror \w+: plugin crashed/)
  })

  it('prints the warnings of a build after its summary, without color', async () => {
    const { start, send, end, blocks } = installPlain()

    await start(plainConfig('petstore'))
    await send({ type: 'kubb:message', data: { level: 'warn', message: 'Prettier not found' } })
    await end()

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[1]).toBe('\n⚠ Prettier not found')
  })

  it('prints only the output of a failed command, after the summary', async () => {
    const { start, send, end, blocks } = installPlain()
    const passed = { command: 'prettier', args: ['--write'], success: true, error: null } as const
    const failed = { command: 'oxlint', args: [], success: false, error: new Error('exit 1'), stdout: '\nsrc/gen/pet.ts: unused import\n' } as const

    await start(plainConfig('petstore'))
    await send({ type: 'kubb:action:end', data: { kind: 'command', id: '1', command: 'prettier', args: ['--write'], success: true } }, passed)
    await send({ type: 'kubb:action:end', data: { kind: 'command', id: '2', command: 'oxlint', args: [], success: false } }, failed)
    await end()

    expect(blocks).toHaveLength(2)
    expect(blocks[1]).toBe('\noutput of `oxlint`:\n  src/gen/pet.ts: unused import')
  })

  it('prints a problem outside a build as it comes', async () => {
    const { report, blocks } = installPlain()

    await report(problem)

    expect(blocks).toStrictEqual([expect.stringMatching(/^error KUBB_REF_NOT_FOUND: missing Pet/)])
  })

  it('leaves out the update notice', async () => {
    const { report, blocks } = installPlain()

    await report(Diagnostics.update({ currentVersion: '5.0.0', latestVersion: '5.1.0' }))

    expect(blocks).toStrictEqual([])
  })

  it('separates the summaries of several configs with a blank line', async () => {
    const { start, end, blocks } = installPlain()

    for (const name of ['first', 'second']) {
      await start(plainConfig(name))
      await end()
    }

    expect(blocks.map((block) => block.startsWith('\n'))).toStrictEqual([false, true])
  })
})

describe('studio session events', () => {
  /**
   * The events of a `kubb studio` connection arrive in between the events of its generations, so the logger of
   * `kubb generate` renders the whole command. Non-TTY here, so the plain writer answers and the output is plain text.
   */
  async function render(feed: (feed: Pick<EventFeed, 'start' | 'end'> & { studio: SendStudio }) => Promise<void>, level: number = logLevel.info) {
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    const lines: Array<string> = []
    using _log = vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(String(line)))

    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: level })
    const push = (event: RunnerEvent) => summary.push(event)
    await feed({ ...createEventFeed(push), studio: (type, data) => push({ type, data, timestamp: 0 } as StudioEvent) })

    return lines
  }

  const connected: StudioEventPayloads['studio:connected'] = {
    url: 'http://localhost:3000',
    versions: { studio: '5.1.0', kubb: '5.0.6', runner: '5.0.6' },
    runner: { slug: 'brave-otter' },
    studioVersion: '5.1.0',
  }

  it('reports the connection, a command, a retry, a refused permission, and a takeover, in order', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 5, 2) })
    const lines = await render(async ({ studio }) => {
      await studio('studio:connected', connected)
      await studio('studio:request:end', { command: 'saveConfig', info: 'applied 2/3 edits to kubb.config.ts' })
      await studio('studio:reconnecting', { delayMs: 30_000 })
      await studio('studio:message', { level: 'warn', message: 'Ignored save: editing kubb.config.ts was not granted', permission: 'allowConfigEdit' })
      await studio('studio:disconnected', { code: 4002, reason: '' })
      await studio('studio:disconnected', { code: 4004, reason: '' })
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
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 9, 13), toFake: ['Date'] })
    const lines = await render(async ({ studio, end }) => {
      await studio('studio:connected', connected)
      await end({ fileCount: 122 })
      await studio('studio:request:end', { command: 'generate', info: '3 plugins, in memory', requestedBy: 'Stijn' })
      await end({ errors: 1 })
      await studio('studio:request:end', { command: 'generate', info: 'Broken spec', requestedBy: 'Ana', failed: true })
      await studio('studio:request:end', { command: 'saveConfig', info: 'applied 1/1 edits to kubb.config.ts', requestedBy: 'Stijn Van Hulle-Peeters' })
    })
    vi.useRealTimers()

    expect(lines).toContainEqual(expect.stringMatching(/^14:09:13 {2}generate {3}by Stijn {9}✓ 122 files in \S+ \(3 plugins, in memory\)$/))
    expect(lines).toContain('14:09:13  generate   by Ana           ✖ 1 error, see Studio')
    expect(lines).toContain('14:09:13  saveConfig by Stijn Van Hulle-Peeters ✓ (applied 1/1 edits to kubb.config.ts)')
  })

  it('prints each run in full before its line, and reads the versions again after a command', async () => {
    using readVersions = vi.spyOn(versions, 'readVersions').mockResolvedValue({ kubb: '5.0.6', packages: {} })
    const config = { name: 'petstore', root: '/tmp', output: { path: 'src/gen', write: false }, plugins: [{}] } as unknown as Config
    const lines = await render(async ({ studio, start, end }) => {
      for (const info of ['first', 'second']) {
        await start(config)
        await end({ fileCount: 2 })
        await studio('studio:request:end', { command: 'generate', info })
      }
    })

    expect(readVersions).toHaveBeenCalledTimes(2)
    const summary = lines.findIndex((line) => line.includes('✓ kubb generate'))
    expect(lines[summary]).toContain('versions: kubb 5.0.6')
    expect(lines[summary + 1]).toMatch(/generate .*\(first\)$/)
  })

  it('drops everything but errors at silent', async () => {
    const lines = await render(async ({ studio }) => {
      await studio('studio:disconnected', { code: 1006, reason: '' })
      await studio('studio:message', { level: 'warn', message: 'Ignored save' })
      // A failure stays visible, or the command exits without saying why.
      await studio('studio:message', { level: 'error', message: 'token revoked' })
    }, logLevel.silent)

    expect(lines).toStrictEqual(['✗ token revoked'])
  })
})
