import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { logLevel } from '@internals/shared'
import { usePlainOutput } from '@internals/shared/mocks'
import { type Config, createRun, type Diagnostic, Diagnostics, Hookable, type KubbHooks, type Run } from '@kubb/core'
import { describe, expect, it, vi } from 'vitest'
import type { StudioEvent, StudioEventPayloads } from '../runnerEvents.ts'
import { createSessionLog } from './sessionLog.ts'

type Session = {
  /** Sends one event of the connection. */
  studio: <TType extends keyof StudioEventPayloads>(type: TType, data: StudioEventPayloads[TType]) => Promise<void>
  /** Sends the events that `send` writes into a run, one at a time. */
  generate: (send: (run: Run) => void) => Promise<void>
}

/** Ends `config` the way core does, with the errors it found. */
function end(run: Run, config: Config, { fileCount = 0, errors = [] }: { fileCount?: number; errors?: Array<Diagnostic> } = {}): void {
  const status = errors.length ? 'failed' : 'success'
  run.emit({ type: 'kubb:run:done', data: { duration: 12, status, fileCount, errors: errors.length, warnings: 0 } }, { config, diagnostics: errors })
}

/** A config that writes nothing, so no test touches the disk. */
function memoryConfig({ name = 'petstore', root = '/tmp' }: { name?: string; root?: string } = {}): Config {
  return { name, root, output: { path: 'src/gen', write: false }, plugins: [{}] } as unknown as Config
}

/** The lines `send` prints outside an interactive terminal, so the output is plain text. */
async function render(send: (session: Session) => Promise<void>, level: number = logLevel.info): Promise<Array<string>> {
  using _output = usePlainOutput()
  const lines: Array<string> = []
  using _log = vi.spyOn(console, 'log').mockImplementation((line) => void lines.push(String(line)))
  const log = createSessionLog({ hooks: new Hookable<KubbHooks>(), logLevel: level, version: '6.0.0' })

  await send({
    studio: (type, data) => log.push({ type, data, timestamp: 0 } as StudioEvent),
    async generate(write) {
      const run = createRun()
      write(run)
      run.close()
      for await (const event of run.events) await log.push(event)
    },
  })

  return lines
}

const connected: StudioEventPayloads['studio:connected'] = {
  url: 'http://localhost:3000',
  versions: { studio: '5.1.0', kubb: '5.0.6', runner: '5.0.6' },
  runner: { slug: 'brave-otter' },
}

describe('createSessionLog', () => {
  it('reports the connection, a command, a retry, a refused permission, and a takeover, in order', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 5, 2) })
    const lines = await render(async ({ studio }) => {
      await studio('studio:connected', connected)
      await studio('studio:request:done', { request: 'saveConfig', message: 'applied 2/3 edits to kubb.config.ts', status: 'success' })
      await studio('studio:disconnected', { code: 1006, reason: '', retryDelayMs: 30_000 })
      await studio('studio:message', { level: 'warn', message: 'Ignored save: editing kubb.config.ts was not granted', permission: 'allowConfigEdit' })
      await studio('studio:disconnected', { code: 4002, reason: '' })
      await studio('studio:disconnected', { code: 4004, reason: '' })
    })

    expect(lines).toStrictEqual([
      '✓ Connected to http://localhost:3000 · v5.0.6 · Studio v5.1.0',
      '14:05:02  saveConfig ✓ (applied 2/3 edits to kubb.config.ts)',
      '⚠ Kubb Studio ended the session (code 1006)',
      'Retrying connection to Kubb Studio in 30s',
      '⚠ Ignored save: editing kubb.config.ts was not granted; pass --allow-config-edit to allow it',
      '⚠ Another process connected to Kubb Studio as this runner, so this one stopped',
      '⚠ Stopped from Kubb Studio. The pairing stays, so `kubb studio start` connects again',
    ])
    vi.useRealTimers()
  })

  it('logs a generate run with who asked, its file count and duration, and a failed one with its errors', async () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 14, 9, 13), toFake: ['Date'] })
    const lines = await render(async ({ studio, generate }) => {
      await studio('studio:connected', connected)
      await generate((run) => end(run, memoryConfig(), { fileCount: 122 }))
      await studio('studio:request:done', { request: 'generate', message: '3 plugins, in memory', requestedBy: 'Stijn', status: 'success' })
      await generate((run) => end(run, memoryConfig(), { errors: [Diagnostics.from(new Error('Broken spec'))] }))
      await studio('studio:request:done', { request: 'generate', message: 'Broken spec', requestedBy: 'Ana', status: 'failed' })
      await studio('studio:request:done', {
        request: 'saveConfig',
        message: 'applied 1/1 edits to kubb.config.ts',
        requestedBy: 'Stijn Van Hulle-Peeters',
        status: 'success',
      })
    })
    vi.useRealTimers()

    expect(lines).toContainEqual(expect.stringMatching(/^14:09:13 {2}generate {3}by Stijn {9}✓ 122 files in \S+ \(3 plugins, in memory\)$/))
    expect(lines).toContain('14:09:13  generate   by Ana           ✖ 1 error, see Studio')
    expect(lines).toContain('14:09:13  saveConfig by Stijn Van Hulle-Peeters ✓ (applied 1/1 edits to kubb.config.ts)')
  })

  it('prints each run in full before its line, and reads the versions again after a command', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-session-'))
    try {
      const plugin = path.join(root, 'node_modules', 'kubb-plugin-docs')
      const install = (version: string) => writeFile(path.join(plugin, 'package.json'), JSON.stringify({ name: 'kubb-plugin-docs', version }))
      await mkdir(plugin, { recursive: true })
      await writeFile(path.join(root, 'package.json'), JSON.stringify({ dependencies: { 'kubb-plugin-docs': '*' } }))
      await writeFile(
        path.join(plugin, 'kubb-extension.json'),
        JSON.stringify({ kind: 'plugin', name: 'docs', export: 'pluginDocs', displayName: 'Docs', description: 'Writes docs.' }),
      )
      const config = memoryConfig({ root })
      const lines = await render(async ({ studio, generate }) => {
        for (const version of ['1.0.0', '2.0.0']) {
          await install(version)
          await generate((run) => {
            run.emit({ type: 'kubb:run:start', data: { name: config.name } }, config)
            end(run, config, { fileCount: 2 })
          })
          await studio('studio:request:done', { request: 'generate', message: version, status: 'success' })
        }
      })

      const summaries = lines.filter((line) => line.includes('✓ kubb generate'))
      expect(summaries).toStrictEqual([expect.stringContaining('kubb-plugin-docs 1.0.0'), expect.stringContaining('kubb-plugin-docs 2.0.0')])
      expect(lines[lines.indexOf(summaries[0]!) + 1]).toMatch(/generate .*\(1\.0\.0\)$/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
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
