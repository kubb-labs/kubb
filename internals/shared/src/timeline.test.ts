import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type Config, createRun, type KubbEventPayloads, type KubbEventType, runOutputPasses } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTimeline } from './timeline.ts'

type TimelineEvent = Parameters<ReturnType<typeof createTimeline>['push']>[0]

type At = <TType extends KubbEventType>(type: TType, data: KubbEventPayloads[TType], ms?: number) => TimelineEvent

// Each run gets its own clock, so the cases never share a timestamp.
function createClock(): At {
  let clock = 0

  return (type, data, ms = 0) => ({ type, data, timestamp: (clock += ms) }) as TimelineEvent
}

// What core sends for a plugin of a generation.
function pluginAction(name: string) {
  return { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name }
}

function toSteps(events: ReadonlyArray<TimelineEvent>) {
  return createTimeline(events).steps
}

function headings(events: ReadonlyArray<TimelineEvent>) {
  return toSteps(events).map(({ status, label, detail, duration }) => [status, label, detail, duration])
}

// A run of two plugins that writes three files, one of them unchanged, then formats and runs one command.
function run({ commandFails = false } = {}): Array<TimelineEvent> {
  const at = createClock()

  return [
    at('kubb:run:start', { command: 'generate', name: 'petStore', plugins: 2 }),
    at(
      'kubb:step:done',
      { step: 'parse', adapter: { name: 'oas' }, nodeCounts: { schemas: 6, operations: 1 }, title: 'Pet Store', input: './petStore.yaml' },
      40,
    ),
    at('kubb:action:start', pluginAction('plugin-ts')),
    at('kubb:action:start', pluginAction('plugin-client')),
    at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 30.4, status: 'success' }, 30),
    at('kubb:action:done', { ...pluginAction('plugin-client'), duration: 32, status: 'success' }, 2),
    at('kubb:step:start', { step: 'files', total: 3 }, 5),
    at('kubb:step:progress', { step: 'files', completed: 1, total: 3, items: ['src/gen/Pet.ts'] }, 1),
    at('kubb:step:done', { step: 'files', total: 3, unchanged: 1 }, 7),
    at('kubb:step:done', { step: 'plugins' }),
    at('kubb:step:start', { step: 'format' }),
    at('kubb:message', { level: 'info', message: 'Auto-detected formatter: oxfmt' }, 10),
    at('kubb:action:start', { kind: 'command', id: 'a', command: 'oxfmt', args: ['src/gen'] }),
    at('kubb:action:output', { id: 'a', line: 'Finished in 3ms' }, 50),
    at('kubb:action:done', { kind: 'command', id: 'a', command: 'oxfmt', status: 'success' }, 10),
    at('kubb:message', { level: 'success', message: 'Formatting with oxfmt on src/gen successfully' }),
    at('kubb:step:done', { step: 'format' }),
    at('kubb:step:start', { step: 'commands' }),
    at('kubb:action:start', { kind: 'command', id: 'b', command: 'tsc', name: 'types', args: ['--noEmit'] }),
    at('kubb:action:output', { id: 'b', line: 'error TS1' }, 20),
    ...(commandFails
      ? [
          at('kubb:action:done', {
            kind: 'command',
            id: 'b',
            command: 'tsc',
            name: 'types',
            status: 'failed',
            exitCode: 2,
            error: { message: '`tsc --noEmit` exited with code 2' },
          }),
          at('kubb:diagnostic', { code: 'KUBB_POST_GENERATE_FAILED', severity: 'error', message: 'Post-generate command failed', help: 'Check the tool.' }),
        ]
      : [at('kubb:action:done', { kind: 'command', id: 'b', step: 'commands', command: 'tsc', name: 'types', status: 'success', duration: 18 })]),
    at('kubb:step:done', { step: 'commands' }, 1),
    at('kubb:run:done', {
      duration: 176,
      fileCount: 3,
      warnings: 0,
      ...(commandFails ? { status: 'failed', errors: 1, failedPlugins: 0 } : { status: 'success' }),
    }),
  ]
}

describe('createTimeline', () => {
  it('leaves the parse step out of a run without an adapter, which goes straight to its plugins', () => {
    const plugins = run().filter(({ type, data }) => !(type === 'kubb:step:done' && (data as { step: string }).step === 'parse'))

    expect(toSteps(plugins).map(({ key }) => key)).not.toContain('parse')
  })

  it('shows the parse step running before any later step starts', () => {
    const start = run().slice(0, 1)

    expect(toSteps(start)[0]).toMatchObject({ key: 'parse', status: 'running' })
  })

  it('fails a parse step the run ended in', () => {
    const at = createClock()
    const events = [...run().slice(0, 1), at('kubb:run:done', { duration: 1, fileCount: 0, failedPlugins: 0, errors: 0, status: 'failed' })]

    expect(toSteps(events)[0]).toMatchObject({ key: 'parse', status: 'failed' })
  })

  it('words each step of a finished run with its detail and duration', () => {
    expect(headings(run())).toStrictEqual([
      ['done', 'Parsed spec', 'Pet Store · 6 schemas · 1 operation', 40],
      ['done', 'Ran 2 plugins', undefined, 32],
      ['done', 'Wrote 2 files', '1 unchanged', 8],
      ['done', 'Formatted', 'oxfmt', 70],
      ['done', 'Ran 1 post-generate command', undefined, 21],
      ['done', 'Generated 3 files', undefined, 176],
    ])
  })

  it('gives a plugin, a file, a tool, and a command one line each, and holds back the verbose ones', () => {
    const lines = Object.fromEntries(
      toSteps(run()).map((step) => [step.key, step.lines.map(({ level, text, duration, verbose }) => ({ level, text, duration, verbose }))]),
    )

    expect(lines).toStrictEqual({
      parse: [{ level: 'info', text: './petStore.yaml · adapter oas', duration: undefined, verbose: true }],
      plugins: [
        { level: 'success', text: 'plugin-ts', duration: 30, verbose: undefined },
        { level: 'success', text: 'plugin-client', duration: 32, verbose: undefined },
      ],
      files: [{ level: 'info', text: 'src/gen/Pet.ts', duration: undefined, verbose: true }],
      format: [
        { level: 'info', text: 'Auto-detected formatter: oxfmt', duration: undefined, verbose: undefined },
        { level: 'success', text: 'oxfmt src/gen', duration: 60, verbose: true },
        { level: 'output', text: 'Finished in 3ms', duration: undefined, verbose: undefined },
      ],
      commands: [
        { level: 'success', text: 'types', duration: 18, verbose: undefined },
        { level: 'output', text: 'error TS1', duration: undefined, verbose: undefined },
      ],
      result: [],
    })
  })

  it('fails the step a command failed in, with its exit code and the problem under it', () => {
    const steps = toSteps(run({ commandFails: true }))
    const commands = steps.find((step) => step.key === 'commands')!

    expect([commands.status, commands.label]).toStrictEqual(['failed', 'Post-generate command failed'])
    expect(commands.lines.map(({ level, text, detail, rows, isProblem }) => ({ level, text, detail, rows, isProblem }))).toStrictEqual([
      { level: 'error', text: 'types', detail: 'exit code 2', rows: undefined, isProblem: undefined },
      { level: 'output', text: 'error TS1', detail: undefined, rows: undefined, isProblem: undefined },
      {
        level: 'error',
        text: 'Post-generate command failed',
        detail: 'KUBB_POST_GENERATE_FAILED',
        rows: [{ label: 'fix', text: 'Check the tool.' }],
        isProblem: true,
      },
    ])
  })

  it('fails the result with the problem count when a command failed', () => {
    expect(headings(run({ commandFails: true })).at(-1)).toStrictEqual(['failed', 'Generation failed', '1 error', 176])
  })

  it('shows the step in flight as running, with its progress', () => {
    const events = run()

    expect(headings(events.slice(0, 1))).toStrictEqual([['running', 'Parsing spec', undefined, undefined]])
    expect(headings(events.slice(0, 5)).at(-1)).toStrictEqual(['running', 'Running plugins', '1/2', undefined])
    expect(headings(events.slice(0, 8)).at(-1)).toStrictEqual(['running', 'Writing files', '1/3', undefined])
    expect(headings(events.slice(0, 13)).at(-1)).toStrictEqual(['running', 'Formatting', 'oxfmt', undefined])
  })

  it('shows a step it has no label for under its name, where it started', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:done', { step: 'parse', adapter: { name: 'oas' } }, 5),
      at('kubb:step:start', { step: 'typecheck', total: 4 }),
      at('kubb:step:progress', { step: 'typecheck', completed: 1 }, 2),
    ]

    expect(headings(events).at(-1)).toStrictEqual(['running', 'typecheck', '1/4', undefined])

    events.push(at('kubb:step:done', { step: 'typecheck' }, 8), at('kubb:step:start', { step: 'format' }))

    expect(headings(events).map(([status, label]) => [status, label])).toStrictEqual([
      ['done', 'Parsed spec'],
      ['done', 'typecheck'],
      ['running', 'Formatting'],
    ])
  })

  it('reads the total a step sends with its progress', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate' }),
      at('kubb:step:start', { step: 'validate' }),
      at('kubb:step:progress', { step: 'validate', completed: 2, total: 5 }),
    ]

    expect(headings(events)).toStrictEqual([['running', 'validate', '2/5', undefined]])
  })

  it('counts a plugin under the step it names, and keeps the total that step was given', () => {
    const at = createClock()
    const plugin = { kind: 'plugin', step: 'custom-plugins', name: 'plugin-ts' }
    const events = [
      at('kubb:run:start', { command: 'generate' }),
      at('kubb:step:start', { step: 'custom-plugins', total: 2 }),
      at('kubb:action:start', plugin),
      at('kubb:action:done', { ...plugin, status: 'success', duration: 3 }, 3),
    ]

    expect(headings(events).at(-1)).toStrictEqual(['running', 'custom-plugins', '1/2', undefined])
  })

  it('shows an action of a kind it does not know as a line in the open step', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:start', { step: 'lint' }),
      at('kubb:action:start', { id: '1', kind: 'rule', name: 'no-unused' }),
      at('kubb:action:done', { id: '1', kind: 'rule', name: 'no-unused', status: 'success' }, 4),
    ]

    expect(
      toSteps(events)
        .at(-1)
        ?.lines.map(({ level, text, duration }) => [level, text, duration]),
    ).toStrictEqual([['success', 'no-unused', 4]])
  })

  it('puts a located problem that no step owns under the result, with where it sits, the fix, and the docs', () => {
    const at = createClock()
    const events = run().slice(0, 10)
    const position = { file: 'bad.yaml', line: 336, column: 17 }
    const docsUrl = 'https://kubb.dev/docs/6.x/reference/diagnostics#kubb-ref-not-found'
    events.push(
      at('kubb:diagnostic', {
        code: 'KUBB_REF_NOT_FOUND',
        severity: 'error',
        message: 'Could not find a definition.',
        help: 'Fix the `$ref`.',
        position,
        docsUrl,
      }),
      at('kubb:run:done', { duration: 90, fileCount: 3, failedPlugins: 0, status: 'failed', errors: 1, warnings: 0 }),
    )

    const result = toSteps(events).at(-1)!

    expect([result.key, result.status, result.label]).toStrictEqual(['result', 'failed', 'Generation failed'])
    expect(result.lines[0]?.rows).toStrictEqual([
      { label: 'at', text: 'bad.yaml:336:17' },
      { label: 'fix', text: 'Fix the `$ref`.' },
      { label: 'docs', text: docsUrl },
    ])
  })

  describe('the plugins step', () => {
    function pluginsRun(at: At): Array<TimelineEvent> {
      return [
        at('kubb:run:start', { command: 'generate', plugins: 2 }),
        at('kubb:step:done', { step: 'parse', adapter: { name: 'oas' } }),
        at('kubb:action:start', pluginAction('plugin-ts')),
        at('kubb:action:start', pluginAction('plugin-zod')),
        at('kubb:message', { level: 'warn', message: 'Deprecated option' }),
        at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 5, status: 'success' }),
      ]
    }

    it('counts the plugins that finished while the others run', () => {
      const events = pluginsRun(createClock())

      expect(headings(events).at(-1)).toStrictEqual(['running', 'Running plugins', '1/2', undefined])
    })

    it('warns on the step a warning came in', () => {
      const at = createClock()
      const events = [...pluginsRun(at), at('kubb:action:done', { ...pluginAction('plugin-zod'), duration: 5, status: 'success' })]

      expect(headings(events).at(-1)).toStrictEqual(['warning', 'Ran 2 plugins', undefined, 0])
    })

    it('fails the step with the plugins that failed', () => {
      const at = createClock()
      const events = [...pluginsRun(at), at('kubb:action:done', { ...pluginAction('plugin-zod'), duration: 5, status: 'failed', error: { message: 'boom' } })]

      expect(headings(events).at(-1)).toStrictEqual(['failed', '1 of 2 plugins failed', 'plugin-zod', 0])
    })

    it('keeps running between two plugins that run one after the other', () => {
      const at = createClock()
      const timeline = createTimeline()
      timeline.push(at('kubb:run:start', { command: 'generate', plugins: 2 }))
      timeline.push(at('kubb:step:done', { step: 'parse', adapter: { name: 'oas' } }))
      timeline.push(at('kubb:action:start', pluginAction('plugin-ts')))
      timeline.push(at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 5, status: 'success' }, 5))

      expect(timeline.steps.find((step) => step.key === 'plugins')?.status).toBe('running')
    })
  })

  it('keeps today’s wording for a runner that does not send the newer fields', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:done', { step: 'parse', adapter: { name: 'oas' } }, 10),
      at('kubb:step:start', { step: 'files', total: 3 }),
      at('kubb:step:done', { step: 'files', total: 3 }, 4),
      at('kubb:run:done', { duration: 20, fileCount: 3, status: 'success' }),
    ]

    expect(headings(events)).toStrictEqual([
      ['done', 'Parsed spec', undefined, 10],
      ['done', 'Wrote 3 files', undefined, 4],
      ['done', 'Generated 3 files', undefined, 20],
    ])
  })

  it('keeps the plugin count in the heading while the plugins report the nodes they visited', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 2 }),
      at('kubb:action:start', pluginAction('plugin-ts')),
      at('kubb:action:start', pluginAction('plugin-client')),
      at('kubb:step:progress', { step: 'plugins', nodes: { completed: 4, total: 13 } }),
      at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 5, status: 'success' }, 5),
      at('kubb:step:progress', { step: 'plugins', nodes: { completed: 13, total: 13 } }),
    ]

    const done = at('kubb:action:done', { ...pluginAction('plugin-client'), duration: 5, status: 'success' })

    expect(toSteps(events)[0]).toMatchObject({ label: 'Running plugins', detail: '1/2' })
    expect(toSteps([...events, done])[0]).toMatchObject({ label: 'Ran 2 plugins' })
  })

  it('reads the events of a v5 runner', () => {
    const at = createClock()
    // What Kubb 5.45.3 sends, under the names of v6. The payloads hold fields that v6 no longer has.
    const start = { command: 'generate' as const, name: 'petstore', plugins: 2, kubbVersion: '5.45.3', capabilities: [] }
    const parsed = {
      step: 'parse',
      config: { name: 'petstore' },
      adapter: { name: 'oas' },
      nodeCounts: { schemas: 1, operations: 1 },
      title: 'Pet Store',
      input: './openapi.yaml',
    }
    const built = { step: 'plugins', files: [{ path: 'src/gen/Pet.ts', name: 'Pet' }], outputDir: '/project/src/gen' }
    const format = { kind: 'command', id: 'a', command: 'oxfmt', args: ['src/gen'] }
    const hello = { kind: 'command', id: 'b', command: 'node', name: 'hello', args: ['hello.mjs'] }
    const fail = { kind: 'command', id: 'c', command: 'node', args: ['fail.mjs'] }
    const events = [
      at('kubb:run:start', start),
      at('kubb:step:done', parsed),
      at('kubb:action:start', pluginAction('plugin-ts')),
      at('kubb:action:start', pluginAction('plugin-barrel')),
      at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 11.18, status: 'success' }),
      at('kubb:action:done', { ...pluginAction('plugin-barrel'), duration: 0.39, status: 'success' }),
      at('kubb:step:start', { step: 'files', total: 3 }),
      at('kubb:step:progress', { step: 'files', completed: 3, total: 3, items: ['src/gen/Pet.ts', 'src/gen/index.ts', 'src/gen/ListPets.ts'] }),
      at('kubb:step:done', { step: 'files', total: 3, unchanged: 0 }),
      at('kubb:step:done', built),
      at('kubb:step:start', { step: 'format' }),
      at('kubb:action:start', format),
      at('kubb:action:output', { id: 'a', line: 'Finished in 2ms on 3 files using 4 threads.' }),
      at('kubb:action:done', { ...format, status: 'success' }),
      at('kubb:message', { level: 'success', message: 'Formatting with oxfmt on src/gen successfully' }),
      at('kubb:step:done', { step: 'format' }),
      at('kubb:step:start', { step: 'commands' }),
      at('kubb:action:start', hello),
      at('kubb:action:output', { id: 'b', line: 'one' }),
      at('kubb:action:done', { ...hello, status: 'success' }),
      at('kubb:message', { level: 'success', message: 'hello successfully executed' }),
      at('kubb:action:start', fail),
      at('kubb:action:output', { id: 'c', line: 'nope' }),
      at('kubb:action:done', { ...fail, status: 'failed', exitCode: 3, error: { message: '`node fail.mjs` exited with code 3' } }),
      at('kubb:diagnostic', {
        code: 'KUBB_POST_GENERATE_FAILED',
        message: 'Post-generate command failed: `node fail.mjs` exited with code 3',
        severity: 'error',
        location: { kind: 'config' },
      }),
      at('kubb:step:done', { step: 'commands' }),
      at('kubb:run:done', { duration: 170, fileCount: 3, failedPlugins: 0, status: 'failed', errors: 1, warnings: 0 }),
    ]

    expect(toSteps(events).map(({ status, label, detail }) => [status, label, detail])).toStrictEqual([
      ['done', 'Parsed spec', 'Pet Store · 1 schema · 1 operation'],
      ['done', 'Ran 2 plugins', undefined],
      ['done', 'Wrote 3 files', undefined],
      ['done', 'Formatted', 'oxfmt'],
      ['failed', '1 of 2 post-generate commands failed', undefined],
      ['failed', 'Generation failed', '1 error'],
    ])
  })

  it('files a warning after the last plugin under the result, not the plugins', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 1 }),
      at('kubb:step:done', { step: 'parse', adapter: { name: 'oas' } }),
      at('kubb:action:start', pluginAction('plugin-ts')),
      at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 5, status: 'success' }, 5),
      at('kubb:message', { level: 'warn', message: 'Barrel skipped' }),
    ]

    expect(toSteps(events).map(({ key, status }) => [key, status])).toStrictEqual([
      ['parse', 'done'],
      ['plugins', 'done'],
      ['result', 'running'],
    ])
  })

  it('names the open step, so the terminal holds a line back while it runs', () => {
    const at = createClock()
    const timeline = createTimeline([at('kubb:run:start', { command: 'generate', plugins: 2 }), at('kubb:action:start', pluginAction('plugin-ts'))])

    expect(timeline.openStepKey).toBe('plugins')
  })

  it('opens the next step when it starts', () => {
    const at = createClock()
    const timeline = createTimeline([at('kubb:run:start', { command: 'generate', plugins: 2 }), at('kubb:action:start', pluginAction('plugin-ts'))])
    timeline.push(at('kubb:step:start', { step: 'files', total: 1 }))

    expect(timeline.openStepKey).toBe('files')
  })

  it('has no open step after the last plugin', () => {
    const at = createClock()
    const timeline = createTimeline([
      at('kubb:run:start', { command: 'generate', plugins: 1 }),
      at('kubb:action:start', pluginAction('plugin-ts')),
      at('kubb:action:done', { ...pluginAction('plugin-ts'), duration: 5, status: 'success' }, 5),
    ])

    expect(timeline.openStepKey).toBeNull()
  })

  it('keeps a command without an id as a line, without mixing it up with another command', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:start', { step: 'commands' }),
      at('kubb:action:start', { kind: 'command', command: 'tsc' }),
      at('kubb:action:done', { kind: 'command', command: 'tsc', status: 'failed', error: { message: 'failed' } }, 3),
      at('kubb:step:done', { step: 'commands' }),
    ]
    const commands = toSteps(events).find((step) => step.key === 'commands')

    expect(commands?.label).toBe('Ran 1 post-generate command')
    expect(commands?.lines.map(({ level, text, duration }) => [level, text, duration])).toStrictEqual([['info', 'tsc', undefined]])
  })

  it('warns on a format step when no formatter was found, with the reason under it', () => {
    const at = createClock()
    const events = [
      at('kubb:run:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:start', { step: 'format' }),
      at('kubb:message', { level: 'warn', message: 'No formatter found (oxfmt, biome, prettier). Skipping formatting.' }),
      at('kubb:step:done', { step: 'format' }, 1),
    ]
    const format = toSteps(events).find((step) => step.key === 'format')

    expect([format?.status, format?.label, format?.lines[0]?.level]).toStrictEqual(['warning', 'Formatted', 'warn'])
  })

  describe('with core', () => {
    let outputPath = ''

    beforeEach(async () => {
      outputPath = await mkdtemp(path.join(tmpdir(), 'kubb-timeline-'))
    })

    afterEach(async () => {
      await rm(outputPath, { recursive: true, force: true })
    })

    it('names the formatter core auto-detects and keeps the message core really sends', async () => {
      await writeFile(path.join(outputPath, 'pet.ts'), 'export const a = 1\n')
      const run = createRun()
      // The repository installs oxfmt, so `auto` finds it from here.
      const config = { root: process.cwd(), output: { path: outputPath, format: 'auto' }, plugins: [] } as unknown as Config

      await runOutputPasses({ config, outputPath, run })
      run.close()
      const format = toSteps(await Array.fromAsync(run.events)).find((step) => step.key === 'format')

      expect(format?.detail).toBe('oxfmt')
      expect(format?.lines[0]?.text).toMatch(/^Auto-detected formatter/)
    })
  })
})
