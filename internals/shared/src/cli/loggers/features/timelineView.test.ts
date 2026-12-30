import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { type Config, createRun, Hookable, type KubbHooks, type KubbEventInput } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { logLevel } from '../../../summary/result.ts'
import { createRichLines } from '../../../mocks.ts'
import { installSummary } from '../summary.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: './petStore.yaml', output: { path: './src/gen' }, plugins: [{}] } as unknown as Config
const plugin = { kind: 'plugin', id: 'plugin:plugin-ts', step: 'plugins', name: 'plugin-ts' }

/** The events of one run after its start, up to the end of the format step. */
function runEvents({ betweenSteps, duringPlugins }: { betweenSteps?: KubbEventInput; duringPlugins?: KubbEventInput } = {}): Array<KubbEventInput> {
  const command = { kind: 'command', id: 'a', command: 'oxfmt', args: [path.join(root, 'src', 'gen')] }

  return [
    { type: 'kubb:step:done', data: { step: 'parse', adapter: { name: 'oas' }, title: 'Pet Store', nodeCounts: { schemas: 6, operations: 7 } } },
    { type: 'kubb:step:start', data: { step: 'plugins', total: 1 } },
    { type: 'kubb:action:start', data: plugin },
    ...(duringPlugins ? [duringPlugins] : []),
    { type: 'kubb:action:done', data: { ...plugin, duration: 12, status: 'success' } },
    { type: 'kubb:step:done', data: { step: 'plugins' } },
    { type: 'kubb:step:start', data: { step: 'files', total: 1 } },
    ...(betweenSteps ? [betweenSteps] : []),
    { type: 'kubb:step:progress', data: { step: 'files', completed: 1, total: 1, items: [path.join('src', 'gen', 'pet.ts')] } },
    { type: 'kubb:step:done', data: { step: 'files', total: 1, unchanged: 0 } },
    { type: 'kubb:step:start', data: { step: 'format' } },
    { type: 'kubb:message', data: { level: 'info', message: 'Auto-detected formatter: oxfmt' } },
    { type: 'kubb:action:start', data: command },
    { type: 'kubb:action:output', data: { id: 'a', line: 'Finished in 3ms' } },
    { type: 'kubb:action:done', data: { ...command, duration: 3, status: 'success' } },
    { type: 'kubb:step:done', data: { step: 'format' } },
  ]
}

/** The rich view of `events` as a person reads it, with the durations that change between runs replaced by `Nms`. */
async function render(events: Array<KubbEventInput>, level: number = logLevel.info): Promise<Array<string>> {
  const lines: Array<string> = []
  const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: level, writer: createRichLines((line) => lines.push(line)), version: '6.0.0' })
  const run = createRun()
  run.emit({ type: 'kubb:run:start', data: { name: config.name } }, config)
  for (const event of events) run.emit(event)
  run.close()
  for await (const event of run.events) await summary.push(event)

  return lines.flatMap((line) => stripVTControlCharacters(line).split('\n')).map((line) => line.replace(/^\[\d\d:\d\d:\d\d\] /, '').replace(/\d+ms/g, 'Nms'))
}

describe('createTimelineView', () => {
  it('ends each step on its heading, with one line per plugin and command', async () => {
    const lines = await render(runEvents())

    expect(lines).toEqual(
      expect.arrayContaining([
        'Parsed spec  Pet Store · 6 schemas · 7 operations · Nms',
        'Ran 1 plugin  Nms',
        '✓ plugin-ts  Nms',
        'Wrote 1 file  Nms',
        'Formatted  oxfmt · Nms',
        '│ Finished in Nms',
      ]),
    )
    expect(lines).not.toContain('src/gen/pet.ts')
  })

  it('adds the written paths and the formatter command line with --verbose', async () => {
    expect(await render(runEvents(), logLevel.verbose)).toEqual(
      expect.arrayContaining([path.join('src', 'gen', 'pet.ts'), `✓ oxfmt ${path.join('src', 'gen')}  Nms`]),
    )
  })

  it('prints a message once when it arrives while files are written', async () => {
    const lines = await render(runEvents({ betweenSteps: { type: 'kubb:message', data: { level: 'info', message: 'Barrel written' } } }))

    expect(lines.filter((line) => line.includes('Barrel written'))).toHaveLength(1)
  })

  it('fails the parse step under the summary when the run ends in it', async () => {
    const lines = await render([{ type: 'kubb:run:done', data: { duration: 12, fileCount: 0, warnings: 0, status: 'failed', errors: 1 } }])

    expect(lines.at(-1)).toBe('✗ Parsing spec failed')
  })

  it('shows how many nodes the plugins visited', async () => {
    const lines = await render(runEvents({ duringPlugins: { type: 'kubb:step:progress', data: { step: 'plugins', nodes: { completed: 4, total: 13 } } } }))

    expect(lines.filter((line) => line.endsWith('nodes'))).toStrictEqual(['Running plugins  4/13 nodes'])
  })
})
