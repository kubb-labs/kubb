import { stripVTControlCharacters } from 'node:util'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ast } from '@kubb/ast'
import { emptyDir, readIfExists, write as writeFileChanged } from '@internals/utils'
import { Hookable, type Config, createKubb, createRun, type Diagnostic, Diagnostics, type KubbEvent, type KubbHooks, type Run } from '@kubb/core'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRichLines } from '../../mocks.ts'
import { logLevel } from '../../summary/result.ts'
import { installSummary } from './summary.ts'
import { createPlainWriter } from './plainWriter.ts'

vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

/** Starts `config` the way core does. */
function start(run: Run, config: Config): void {
  run.emit({ type: 'kubb:run:start', data: { command: 'generate', name: config.name, plugins: config.plugins.length } }, config)
}

/** Ends `config` the way core does, with the errors it found. */
function end(run: Run, config: Config, { fileCount = 0, errors = [] }: { fileCount?: number; errors?: Array<Diagnostic> } = {}): void {
  const totals = { duration: 12, fileCount, warnings: 0 }
  run.emit(
    {
      type: 'kubb:run:done',
      data: errors.length ? { ...totals, status: 'failed', failedPlugins: 0, errors: errors.length } : { ...totals, status: 'success' },
    },
    { config, diagnostics: errors },
  )
}

/** A config that writes nothing, so no test touches the disk. */
function memoryConfig(name: string): Config {
  return { name, root: '/tmp', output: { path: 'src/gen', write: false }, plugins: [] } as unknown as Config
}

/** Hands `push` the events that `send` writes into a run, one at a time. */
async function pushRun({ push, send }: { push: (event: KubbEvent) => Promise<void>; send: (run: Run) => void }): Promise<void> {
  const run = createRun()
  send(run)
  run.close()
  for await (const event of run.events) await push(event)
}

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

  await hooks.callHook('kubb:plugins:done', { config, files })
  if (cleaned) await emptyDir(output)
  for (const [index, [path, source]] of entries.entries()) {
    const stored = !write || (cleaned && path.startsWith(`${output}/`)) ? null : await readIfExists(path)
    if (write && stored?.trim() !== source.trim()) await writeFileChanged(path, source)
    await hooks.callHook('kubb:file:processed', { file: { ...files[index]!, text: source } })
  }
  await pushRun({
    push,
    send(run) {
      start(run, config)
      end(run, config, { fileCount: files.length })
    },
  })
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
  const summary = installSummary({ hooks, logLevel: logLevel.info, writer: createRichLines((line) => lines.push(line)), version: '6.0.0' })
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
        version: '6.0.0',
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
      expect(text).toContain('  1 added · 2 modified · 1 deleted')
      expect(text.includes('+3 −3')).toBe(dryRun)
      if (dryRun) {
        expect(text).toContain('Nothing was written.')
        expect(await readFile(stale, 'utf8')).toBe('gone')
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('counts an unchanged rerun, an edited file, and a file clean deletes against what the run found', async () => {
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
      expect(edited).toContain('  1 modified')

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
      expect(cleaned).toContain('  1 modified · 1 deleted')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it.each([
    ['rich', createRichLines, true],
    ['plain', createPlainWriter, false],
  ] as const)('shows the write count while files are written, only in %s output', async (_mode, createWriter, shown) => {
    const lines: Array<string> = []
    const summary = installSummary({
      hooks: new Hookable<KubbHooks>(),
      logLevel: logLevel.info,
      writer: createWriter((line) => lines.push(line)),
      version: '6.0.0',
    })
    const config = createKubb({ root: '/tmp', input: './spec.yaml', output: { path: './gen', write: false } }).config
    await pushRun({
      push: (event) => summary.push(event),
      send(run) {
        start(run, config)
        run.emit({ type: 'kubb:step:start', data: { step: 'files', total: 2 } })
        run.emit({ type: 'kubb:step:progress', data: { step: 'files', completed: 2, total: 2, items: ['gen/a.ts', 'gen/b.ts'] } })
        run.emit({ type: 'kubb:step:done', data: { step: 'files', total: 2, unchanged: 0 } })
      },
    })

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
      const summary = installSummary({ hooks, logLevel: logLevel.info, writer: createPlainWriter((line) => writes.push(`${line}\n`)), version: '6.0.0' })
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

    it('hands the plain summary each changed file with its status', async () => {
      const text = await generatePlain()

      expect(text).toMatch(/^✓ kubb generate · 2 files changed · \d/)
      expect(text).toContain('modified  gen/pet.ts\n')
      expect(text).toContain('added     gen/tag.ts')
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
    const config = memoryConfig('petstore')
    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info, version: '6.0.0' })
    await pushRun({
      push: (event) => summary.push(event),
      send(run) {
        start(run, config)
        end(run, config)
      },
    })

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
    const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: logLevel.info, writer, version: '6.0.0' })

    await pushRun({
      push: (event) => summary.push(event),
      send(run) {
        start(run, memoryConfig('first'))
        Diagnostics.emit(run, { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' })
        start(run, memoryConfig('second'))
      },
    })

    const problemAt = lines.findIndex((line) => line.includes('missing Pet'))
    expect(problemAt).toBeGreaterThan(-1)
    expect(problemAt).toBeLessThan(lines.findIndex((line) => line.includes('Generation failed')))
  })
})

describe('plain output', () => {
  const config = memoryConfig('petstore')
  const problem = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' } as const

  /** The blocks the plain writer prints for the events that `send` writes into a run. */
  async function printPlain(send: (run: Run) => void): Promise<Array<string>> {
    const blocks: Array<string> = []
    const summary = installSummary({
      hooks: new Hookable<KubbHooks>(),
      logLevel: logLevel.info,
      writer: createPlainWriter((block) => blocks.push(block)),
      version: '6.0.0',
    })
    await pushRun({ push: (event) => summary.push(event), send })

    return blocks
  }

  it('prints only the summary, without the group, steps, or progress', async () => {
    const blocks = await printPlain((run) => {
      start(run, config)
      run.emit({ type: 'kubb:message', data: { level: 'info', message: 'Auto-detected formatter' } })
      end(run, config)
    })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[0]).toContain('config: petstore')
  })

  it('prints a problem from inside a build once, in the summary after the headline', async () => {
    const blocks = await printPlain((run) => {
      start(run, config)
      Diagnostics.emit(run, problem)
      end(run, config, { errors: [problem] })
    })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed · 1 error · /)
    expect(blocks[0]?.match(/error KUBB_REF_NOT_FOUND/g)).toHaveLength(1)
  })

  it.each([
    ['as its cause', Diagnostics.from(new Error('setup failed'))],
    ['wrapped', { ...Diagnostics.from(new Error('setup failed')), help: 'Check the setup.' }],
  ])('prints an uncoded error once, in the summary, when the run got it %s', async (_label, diagnostic) => {
    const blocks = await printPlain((run) => {
      start(run, config)
      Diagnostics.emit(run, diagnostic)
      end(run, config, { errors: [diagnostic] })
    })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.match(/^error KUBB_UNKNOWN/gm)).toHaveLength(1)
  })

  it('prints a problem from a config that never ended under a failed verdict before the next config starts', async () => {
    const blocks = await printPlain((run) => {
      start(run, memoryConfig('first'))
      Diagnostics.emit(run, new Error('plugin crashed'))
      start(run, memoryConfig('second'))
    })

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatch(/^✗ kubb generate failed\nconfig: first\n\nerror \w+: plugin crashed/)
  })

  it('prints the warnings of a build after its summary, without color', async () => {
    const blocks = await printPlain((run) => {
      start(run, config)
      run.emit({ type: 'kubb:message', data: { level: 'warn', message: 'Prettier not found' } })
      end(run, config)
    })

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatch(/^✓ kubb generate · /)
    expect(blocks[1]).toBe('\n⚠ Prettier not found')
  })

  it('prints only the output of a failed command, after the summary', async () => {
    const passed = { command: 'prettier', args: ['--write'], success: true, error: null } as const
    const failed = { command: 'oxlint', args: [], success: false, error: new Error('exit 1'), stdout: '\nsrc/gen/pet.ts: unused import\n' } as const
    const blocks = await printPlain((run) => {
      start(run, config)
      run.emit({ type: 'kubb:action:done', data: { kind: 'command', id: '1', command: 'prettier', status: 'success' } }, passed)
      run.emit({ type: 'kubb:action:done', data: { kind: 'command', id: '2', command: 'oxlint', status: 'failed', error: { message: 'exit 1' } } }, failed)
      end(run, config)
    })

    expect(blocks).toHaveLength(2)
    expect(blocks[1]).toBe('\noutput of `oxlint`:\n  src/gen/pet.ts: unused import')
  })

  it('prints a problem outside a build as it comes', async () => {
    const blocks = await printPlain((run) => {
      Diagnostics.emit(run, problem)
    })

    expect(blocks).toStrictEqual([expect.stringMatching(/^error KUBB_REF_NOT_FOUND: missing Pet/)])
  })

  it('leaves out the update notice', async () => {
    const blocks = await printPlain((run) => {
      Diagnostics.emit(run, Diagnostics.update({ currentVersion: '5.0.0', latestVersion: '5.1.0' }))
    })

    expect(blocks).toStrictEqual([])
  })

  it('separates the summaries of several configs with a blank line', async () => {
    const blocks = await printPlain((run) => {
      for (const name of ['first', 'second']) {
        start(run, memoryConfig(name))
        end(run, memoryConfig(name))
      }
    })

    expect(blocks.map((block) => block.startsWith('\n'))).toStrictEqual([false, true])
  })
})
