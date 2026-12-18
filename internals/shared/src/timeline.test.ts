import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hookable, memoryStorage, runOutputPasses } from '@kubb/core'
import type { Config, KubbHooks } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createEventSerializer } from './eventSerializer.ts'
import { generationHookTypes } from './kubbEvents.ts'
import type { GenerationHookPayloads, GenerationHookType, KubbEvent } from './kubbEvents.ts'
import { createTimeline } from './timeline.ts'
import { toKubbEvent } from './toKubbEvent.ts'

type TimelineEvent = Parameters<ReturnType<typeof createTimeline>['push']>[0]

type Payloads = GenerationHookPayloads & {
  [TType in KubbEvent['type']]: Extract<KubbEvent, { type: TType }>['data'] | GenerationHookPayloads[TType & GenerationHookType]
}

type At = <TType extends keyof Payloads>(type: TType, data: Payloads[TType], ms?: number) => TimelineEvent

// Each run gets its own clock, so the cases never share a timestamp. A payload given as a list is a hook's, and goes
// through the same conversion the serializer runs.
function createClock(): At {
  let clock = 0

  return (type, data, ms = 0) => {
    const event = Array.isArray(data)
      ? toKubbEvent({ type: type as GenerationHookType, data: data as GenerationHookPayloads[GenerationHookType] })
      : { type, data }
    if (!event) throw new Error(`${type} sends no event`)

    return { ...event, timestamp: (clock += ms) } as TimelineEvent
  }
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
    at('kubb:generation:start', [{ name: 'petStore', plugins: 2 }]),
    at(
      'kubb:build:start',
      [{ config: {}, adapter: { name: 'oas' }, nodeCounts: { schemas: 6, operations: 1 }, title: 'Pet Store', input: './petStore.yaml' }],
      40,
    ),
    at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }]),
    at('kubb:plugin:start', [{ plugin: { name: 'plugin-client' } }]),
    at('kubb:plugin:end', [{ plugin: { name: 'plugin-ts' }, duration: 30.4, success: true }], 30),
    at('kubb:plugin:end', [{ plugin: { name: 'plugin-client' }, duration: 32, success: true }], 2),
    at('kubb:files:processing:start', [{ total: 3 }], 5),
    at('kubb:files:processing:update', [{ files: [{ file: 'src/gen/Pet.ts', processed: 1, total: 3, percentage: 33 }] }], 1),
    at('kubb:files:processing:end', [{ total: 3, unchanged: 1 }], 7),
    at('kubb:build:end', [{ files: [], outputDir: './src/gen' }]),
    at('kubb:format:start', []),
    at('kubb:info', [{ message: 'Auto-detected formatter: oxfmt' }], 10),
    at('kubb:command:start', [{ id: 'a', command: 'oxfmt', args: ['src/gen'] }]),
    at('kubb:command:line', [{ id: 'a', line: 'Finished in 3ms' }], 50),
    at('kubb:command:end', [{ id: 'a', command: 'oxfmt', args: ['src/gen'], success: true }], 10),
    at('kubb:success', [{ message: 'Formatting with oxfmt on src/gen successfully' }]),
    at('kubb:format:end', []),
    at('kubb:commands:start', []),
    at('kubb:command:start', [{ id: 'b', command: 'tsc', name: 'types', args: ['--noEmit'] }]),
    at('kubb:command:line', [{ id: 'b', line: 'error TS1' }], 20),
    ...(commandFails
      ? [
          at('kubb:command:end', [
            { id: 'b', command: 'tsc', name: 'types', success: false, exitCode: 2, error: { message: '`tsc --noEmit` exited with code 2' } },
          ]),
          at('kubb:diagnostic', [{ code: 'KUBB_POST_GENERATE_FAILED', severity: 'error', message: 'Post-generate command failed', help: 'Check the tool.' }]),
        ]
      : [at('kubb:command:end', [{ id: 'b', command: 'tsc', name: 'types', success: true }])]),
    at('kubb:commands:end', [], 1),
    at('kubb:generation:summary', [
      { duration: 176, fileCount: 3, failedPlugins: 0, status: commandFails ? 'failed' : 'success', errors: commandFails ? 1 : 0, warnings: 0 },
    ]),
  ]
}

describe('createTimeline', () => {
  it('leaves the parse step out of a run without an adapter, which goes straight to its plugins', () => {
    const plugins = run().filter(({ type, data }) => !(type === 'kubb:step:end' && (data as { step: string }).step === 'parse'))

    expect(toSteps(plugins).map(({ key }) => key)).not.toContain('parse')
  })

  it('shows the parse step running before any later step starts', () => {
    const start = run().slice(0, 1)

    expect(toSteps(start)[0]).toMatchObject({ key: 'parse', status: 'running' })
  })

  it('fails a parse step the run ended in', () => {
    const at = createClock()
    const events = [...run().slice(0, 1), at('kubb:generation:summary', [{ duration: 1, fileCount: 0, failedPlugins: 0, status: 'failed' }])]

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
        { level: 'success', text: 'types', duration: 20, verbose: undefined },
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

  it('reads a run sent as events the same as one built from hook payloads', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'generate', name: 'petStore', plugins: 1 }),
      at('kubb:step:end', { step: 'parse', config: {}, adapter: { name: 'oas' }, title: 'Pet Store' }, 40),
      at('kubb:action:start', { id: 'plugin:plugin-ts', kind: 'plugin', step: 'plugins', name: 'plugin-ts' }),
      at('kubb:action:end', { id: 'plugin:plugin-ts', kind: 'plugin', step: 'plugins', name: 'plugin-ts', duration: 12, success: true }, 12),
      at('kubb:step:start', { step: 'files', total: 2 }),
      at('kubb:step:progress', { step: 'files', completed: 1, total: 2, items: ['pet.ts'] }, 3),
      at('kubb:step:end', { step: 'files', total: 2, unchanged: 1 }, 3),
      at('kubb:step:start', { step: 'commands' }),
      at('kubb:action:start', { id: '1', kind: 'command', command: 'tsc', args: ['--noEmit'] }),
      at('kubb:action:end', { id: '1', kind: 'command', command: 'tsc', args: ['--noEmit'], success: false, exitCode: 2 }, 20),
      at('kubb:step:end', { step: 'commands' }),
      at('kubb:message', { level: 'warn', message: 'Check the output' }),
      at('kubb:result', { duration: 78, fileCount: 2, failedPlugins: 0, status: 'failed', errors: 1, warnings: 0 }),
    ]

    expect(headings(events)).toStrictEqual([
      ['done', 'Parsed spec', 'Pet Store', 40],
      ['done', 'Ran 1 plugin', undefined, 12],
      ['done', 'Wrote 1 file', '1 unchanged', 6],
      ['failed', 'Post-generate command failed', undefined, 20],
      ['failed', 'Generation failed', '1 error', 78],
    ])
  })

  it('shows a step it has no label for under the label the runner sent, where it started', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:end', { step: 'parse', config: {}, adapter: { name: 'oas' } }, 5),
      at('kubb:step:start', { step: 'typecheck', label: 'Type checking', total: 4 }),
      at('kubb:step:progress', { step: 'typecheck', completed: 1 }, 2),
    ]

    expect(headings(events).at(-1)).toStrictEqual(['running', 'Type checking', '1/4', undefined])

    events.push(at('kubb:step:end', { step: 'typecheck' }, 8), at('kubb:step:start', { step: 'format' }))

    expect(headings(events).map(([status, label]) => [status, label])).toStrictEqual([
      ['done', 'Parsed spec'],
      ['done', 'Type checking'],
      ['running', 'Formatting'],
    ])
  })

  it('shows a run of another command by its own steps and the label of its result', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'add' }),
      at('kubb:step:start', { step: 'registry', label: 'Reading the registry' }),
      at('kubb:step:end', { step: 'registry' }, 30),
      at('kubb:message', { level: 'success', message: 'Plugin plugin-ts v5.1.0', details: ['Packages  @kubb/plugin-ts'] }),
      at('kubb:result', { duration: 90, status: 'planned', label: 'Plugin not added', details: ['Dry run: nothing was installed.'] }),
    ]

    expect(headings(events)).toStrictEqual([
      ['done', 'Reading the registry', undefined, 30],
      ['warning', 'Plugin not added', undefined, 90],
    ])
    expect(
      toSteps(events)
        .at(-1)
        ?.lines.map(({ text }) => text),
    ).toStrictEqual(['Plugin plugin-ts v5.1.0', 'Packages  @kubb/plugin-ts', 'Dry run: nothing was installed.'])
  })

  it('reads the total a step sends with its progress', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'validate' }),
      at('kubb:step:start', { step: 'validate', label: 'Validating' }),
      at('kubb:step:progress', { step: 'validate', completed: 2, total: 5 }),
    ]

    expect(headings(events)).toStrictEqual([['running', 'Validating', '2/5', undefined]])
  })

  it('counts a plugin under the step it names, and keeps the total that step was given', () => {
    const at = createClock()
    const plugin = { kind: 'plugin', step: 'custom-plugins', name: 'plugin-ts' }
    const events = [
      at('kubb:start', { command: 'generate' }),
      at('kubb:step:start', { step: 'custom-plugins', label: 'Running custom plugins', total: 2 }),
      at('kubb:action:start', plugin),
      at('kubb:action:end', { ...plugin, success: true, duration: 3 }, 3),
    ]

    expect(headings(events).at(-1)).toStrictEqual(['running', 'Running custom plugins', '1/2', undefined])
  })

  it('keeps the lines under an error message', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'validate' }),
      at('kubb:message', { level: 'error', message: 'Validation failed', details: ['Missing schema Pet'] }),
    ]

    expect(
      toSteps(events)
        .at(-1)
        ?.lines.map(({ level, text }) => [level, text]),
    ).toStrictEqual([
      ['error', 'Validation failed'],
      ['info', 'Missing schema Pet'],
    ])
  })

  it('shows an action of a kind it does not know as a line in the open step', () => {
    const at = createClock()
    const events = [
      at('kubb:start', { command: 'generate', plugins: 0 }),
      at('kubb:step:start', { step: 'lint' }),
      at('kubb:action:start', { id: '1', kind: 'rule', name: 'no-unused' }),
      at('kubb:action:end', { id: '1', kind: 'rule', name: 'no-unused', success: true }, 4),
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
    const docsUrl = 'https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found'
    events.push(
      at('kubb:diagnostic', [
        { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition.', help: 'Fix the `$ref`.', position, docsUrl },
      ]),
      at('kubb:generation:summary', [{ duration: 90, fileCount: 3, failedPlugins: 0, status: 'failed', errors: 1, warnings: 0 }]),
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
        at('kubb:generation:start', [{ plugins: 2 }]),
        at('kubb:build:start', [{ config: {}, adapter: { name: 'oas' } }]),
        at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }]),
        at('kubb:plugin:start', [{ plugin: { name: 'plugin-zod' } }]),
        at('kubb:warn', [{ message: 'Deprecated option' }]),
        at('kubb:plugin:end', [{ plugin: { name: 'plugin-ts' }, duration: 5, success: true }]),
      ]
    }

    it('counts the plugins that finished while the others run', () => {
      const events = pluginsRun(createClock())

      expect(headings(events).at(-1)).toStrictEqual(['running', 'Running plugins', '1/2', undefined])
    })

    it('warns on the step a warning came in', () => {
      const at = createClock()
      const events = [...pluginsRun(at), at('kubb:plugin:end', [{ plugin: { name: 'plugin-zod' }, duration: 5, success: true }])]

      expect(headings(events).at(-1)).toStrictEqual(['warning', 'Ran 2 plugins', undefined, 0])
    })

    it('fails the step with the plugins that failed', () => {
      const at = createClock()
      const events = [...pluginsRun(at), at('kubb:plugin:end', [{ plugin: { name: 'plugin-zod' }, duration: 5, success: false }])]

      expect(headings(events).at(-1)).toStrictEqual(['failed', '1 of 2 plugins failed', 'plugin-zod', 0])
    })

    it('keeps running between two plugins that run one after the other', () => {
      const at = createClock()
      const timeline = createTimeline()
      timeline.push(at('kubb:generation:start', [{ plugins: 2 }]))
      timeline.push(at('kubb:build:start', [{ config: {}, adapter: { name: 'oas' } }]))
      timeline.push(at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }]))
      timeline.push(at('kubb:plugin:end', [{ plugin: { name: 'plugin-ts' }, duration: 5, success: true }], 5))

      expect(timeline.steps.find((step) => step.key === 'plugins')?.status).toBe('running')
    })
  })

  it('keeps today’s wording for a runner that does not send the newer fields', () => {
    const at = createClock()
    const events = [
      at('kubb:generation:start', [{ plugins: 0 }]),
      at('kubb:build:start', [{ config: {}, adapter: { name: 'oas' } }], 10),
      at('kubb:files:processing:start', [{ total: 3 }]),
      at('kubb:files:processing:end', [{ total: 3 }], 4),
      at('kubb:generation:summary', [{ duration: 20, fileCount: 3, failedPlugins: 0, status: 'success' }]),
    ]

    expect(headings(events)).toStrictEqual([
      ['done', 'Parsed spec', undefined, 10],
      ['done', 'Wrote 3 files', undefined, 4],
      ['done', 'Generated 3 files', undefined, 20],
    ])
  })

  it('files a warning after the last plugin under the result, not the plugins', () => {
    const at = createClock()
    const events = [
      at('kubb:generation:start', [{ plugins: 1 }]),
      at('kubb:build:start', [{ config: {}, adapter: { name: 'oas' } }]),
      at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }]),
      at('kubb:plugin:end', [{ plugin: { name: 'plugin-ts' }, duration: 5, success: true }], 5),
      at('kubb:warn', [{ message: 'Barrel skipped' }]),
    ]

    expect(toSteps(events).map(({ key, status }) => [key, status])).toStrictEqual([
      ['parse', 'done'],
      ['plugins', 'done'],
      ['result', 'running'],
    ])
  })

  it('names the open step, so the terminal holds a line back while it runs', () => {
    const at = createClock()
    const timeline = createTimeline([at('kubb:generation:start', [{ plugins: 2 }]), at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }])])

    expect(timeline.openStepKey).toBe('plugins')
  })

  it('opens the next step when it starts', () => {
    const at = createClock()
    const timeline = createTimeline([at('kubb:generation:start', [{ plugins: 2 }]), at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }])])
    timeline.push(at('kubb:files:processing:start', [{ total: 1 }]))

    expect(timeline.openStepKey).toBe('files')
  })

  it('has no open step after the last plugin', () => {
    const at = createClock()
    const timeline = createTimeline([
      at('kubb:generation:start', [{ plugins: 1 }]),
      at('kubb:plugin:start', [{ plugin: { name: 'plugin-ts' } }]),
      at('kubb:plugin:end', [{ plugin: { name: 'plugin-ts' }, duration: 5, success: true }], 5),
    ])

    expect(timeline.openStepKey).toBeNull()
  })

  it('keeps a command without an id as a line, without mixing it up with another command', () => {
    const at = createClock()
    const events = [
      at('kubb:generation:start', [{ plugins: 0 }]),
      at('kubb:commands:start', []),
      at('kubb:command:start', [{ command: 'tsc' }]),
      at('kubb:command:end', [{ command: 'tsc', success: false, error: { message: 'failed' } }], 3),
      at('kubb:commands:end', []),
    ]
    const commands = toSteps(events).find((step) => step.key === 'commands')

    expect(commands?.label).toBe('Ran 1 post-generate command')
    expect(commands?.lines.map(({ level, text, duration }) => [level, text, duration])).toStrictEqual([['info', 'tsc', undefined]])
  })

  it('warns on a format step when no formatter was found, with the reason under it', () => {
    const at = createClock()
    const events = [
      at('kubb:generation:start', [{ plugins: 0 }]),
      at('kubb:format:start', []),
      at('kubb:warn', [{ message: 'No formatter found (oxfmt, biome, prettier). Skipping formatting.' }]),
      at('kubb:format:end', [], 1),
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
      const hooks = new Hookable<KubbHooks>()
      const serializer = createEventSerializer()
      const events: Array<TimelineEvent> = []
      for (const type of generationHookTypes) {
        hooks.hook(type, (...args: Array<unknown>) => {
          const event = serializer.toEvent({ type, args: args as KubbHooks[typeof type] })
          if (event) events.push({ ...event, timestamp: 0 })
        })
      }
      // The repository installs oxfmt, so `auto` finds it from here.
      const config = { root: process.cwd(), output: { path: outputPath, format: 'auto' }, plugins: [], storage: memoryStorage() } as unknown as Config

      await runOutputPasses({ config, outputPath, hooks })
      const format = toSteps(events).find((step) => step.key === 'format')

      expect(format?.detail).toBe('oxfmt')
      expect(format?.lines[0]?.text).toMatch(/^Auto-detected formatter/)
    })
  })
})
