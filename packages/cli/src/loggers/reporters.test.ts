import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Config, createRun, Diagnostics, type Run } from '@kubb/core'
import { createReporter, formatAnnotation, type Reporter } from './reporters.ts'

afterEach(() => void vi.unstubAllEnvs())

// The lines a reporter writes for what `send` puts in a run.
async function reportLines({ reporter, send }: { reporter: Reporter; send: (run: Run) => void }): Promise<Array<string>> {
  const lines: Array<string> = []
  const report = createReporter({ reporter, write: (line) => lines.push(line) })
  const run = createRun({ id: 'run' })
  send(run)
  run.close()
  for await (const event of run.events) report?.(event)

  return lines
}

describe('formatAnnotation', () => {
  it('names the file, the line, and the column of a problem', () => {
    const position = { file: 'openapi.yaml', line: 4, column: 5 }

    expect(formatAnnotation({ severity: 'warning', title: 'KUBB_DEPRECATED', message: 'Pet is deprecated', position })).toBe(
      '::warning title=KUBB_DEPRECATED,file=openapi.yaml,line=4,col=5::Pet is deprecated',
    )
  })

  it.each([
    ['error', 'error'],
    ['warning', 'warning'],
    ['warn', 'warning'],
    ['info', 'notice'],
    ['later', 'notice'],
  ])('shows the severity %s as %s', (severity, command) => {
    expect(formatAnnotation({ severity, title: 'Kubb', message: 'text' })).toBe(`::${command} title=Kubb::text`)
  })

  it('escapes a message that tries to start a workflow command of its own', () => {
    const message = '100%\r\n::set-output name=token::stolen'

    expect(formatAnnotation({ severity: 'error', title: 'Kubb', message })).toBe('::error title=Kubb::100%25%0D%0A::set-output name=token::stolen')
  })

  it('escapes a file name that tries to add a property or end the command', () => {
    const position = { file: 'a,line=9::b\n%.yaml', line: 1, column: 1 }

    expect(formatAnnotation({ severity: 'error', title: 'Kubb', message: 'text', position })).toBe(
      '::error title=Kubb,file=a%2Cline=9%3A%3Ab%0A%25.yaml,line=1,col=1::text',
    )
  })
})

describe('createReporter', () => {
  it('adds nothing to the terminal output by default', () => {
    expect(createReporter({ reporter: 'default', write: () => {} })).toBeUndefined()
  })

  it('writes one JSON object per line for json', async () => {
    const lines = await reportLines({
      reporter: 'json',
      send: (run) => {
        run.emit({ type: 'kubb:step:start', data: { step: 'files', total: 2 } })
        run.emit({ type: 'kubb:message', data: { level: 'info', message: 'two\nlines' } })
      },
    })

    expect(lines.map((line) => JSON.parse(line))).toStrictEqual([
      { seq: 0, run: { id: 'run' }, timestamp: expect.any(Number), type: 'kubb:step:start', data: { step: 'files', total: 2 } },
      { seq: 1, run: { id: 'run' }, timestamp: expect.any(Number), type: 'kubb:message', data: { level: 'info', message: 'two\nlines' } },
    ])
    expect(lines.some((line) => line.includes('\n'))).toBe(false)
  })

  it('annotates a problem on its path from the root of the repository for github', async () => {
    vi.stubEnv('GITHUB_WORKSPACE', '/repo')
    const config = { root: '/repo/apps/web' } as Config

    const lines = await reportLines({
      reporter: 'github',
      send: (run) => {
        run.emit({ type: 'kubb:start', data: { command: 'generate' } }, config)
        run.emit({
          type: 'kubb:diagnostic',
          data: {
            code: 'KUBB_REF_NOT_FOUND',
            message: 'No Pet',
            severity: 'error',
            help: 'Add it.',
            docsUrl: 'https://kubb.dev/docs',
            position: { file: 'spec/openapi.yaml', line: 4, column: 5 },
          },
        })
      },
    })

    expect(lines).toStrictEqual([
      '::error title=KUBB_REF_NOT_FOUND,file=apps/web/spec/openapi.yaml,line=4,col=5::No Pet%0Afix: Add it.%0Adocs: https://kubb.dev/docs',
    ])
  })

  it('annotates only what a person has to act on for github', async () => {
    const lines = await reportLines({
      reporter: 'github',
      send: (run) => {
        run.emit({ type: 'kubb:message', data: { level: 'success', message: 'done' } })
        run.emit({ type: 'kubb:message', data: { level: 'warn', message: 'No formatter found' } })
        run.emit({ type: 'kubb:diagnostic', data: { code: Diagnostics.code.updateAvailable, message: 'An update is available', severity: 'info' } })
        run.emit({ type: 'kubb:result', data: { duration: 1, status: 'failed' } })
      },
    })

    expect(lines).toStrictEqual(['::warning title=Kubb::No formatter found'])
  })
})
