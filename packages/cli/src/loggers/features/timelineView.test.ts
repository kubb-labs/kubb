import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { type Config, Hookable, type KubbHooks, type SerializedEvent } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { logLevel } from '@internals/shared'
import { createEventFeed, type EventFeed } from '../../__tests__/eventFeed.ts'
import { createRichLines } from '../../__tests__/richLines.ts'
import { installSummary } from '../summary.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: './petStore.yaml', output: { path: './src/gen' }, plugins: [{}] } as unknown as Config
const plugin = { kind: 'plugin', id: 'plugin:plugin-ts', step: 'plugins', name: 'plugin-ts' }

/** Sends the events of one run, up to the end of the format step. */
async function run({ start, send }: EventFeed, { betweenSteps, duringPlugins }: { betweenSteps?: SerializedEvent; duringPlugins?: SerializedEvent } = {}) {
  const command = { kind: 'command', id: 'a', command: 'oxfmt', args: [path.join(root, 'src', 'gen')] }
  await start(config)
  const parsed = { step: 'parse', adapter: { name: 'oas' }, title: 'Pet Store', nodeCounts: { schemas: 6, operations: 7 } }
  await send({ type: 'kubb:step:end', data: parsed })
  await send({ type: 'kubb:action:start', data: plugin })
  if (duringPlugins) await send(duringPlugins)
  await send({ type: 'kubb:action:end', data: { ...plugin, duration: 12, success: true } })
  await send({ type: 'kubb:step:start', data: { step: 'files', total: 1 } })
  if (betweenSteps) await send(betweenSteps)
  await send({ type: 'kubb:step:progress', data: { step: 'files', completed: 1, total: 1, items: [path.join('src', 'gen', 'pet.ts')] } })
  await send({ type: 'kubb:step:end', data: { step: 'files', total: 1, unchanged: 0 } })
  await send({ type: 'kubb:step:start', data: { step: 'format' } })
  await send({ type: 'kubb:message', data: { level: 'info', message: 'Auto-detected formatter: oxfmt' } })
  await send({ type: 'kubb:action:start', data: command })
  await send({ type: 'kubb:action:output', data: { id: 'a', line: 'Finished in 3ms' } })
  await send({ type: 'kubb:action:end', data: { ...command, success: true } })
  await send({ type: 'kubb:step:end', data: { step: 'format' } })
}

/** The rich view as a person reads it, with the durations that change between runs replaced by `Nms`. */
function richLines(level: number) {
  const lines: Array<string> = []
  const summary = installSummary({ hooks: new Hookable<KubbHooks>(), logLevel: level, writer: createRichLines((line) => lines.push(line)) })
  const feed = createEventFeed((event) => summary.push(event))
  const read = () =>
    lines.flatMap((line) => stripVTControlCharacters(line).split('\n')).map((line) => line.replace(/^\[\d\d:\d\d:\d\d\] /, '').replace(/\d+ms/g, 'Nms'))
  return { feed, read }
}

describe('createTimelineView', () => {
  it('ends each step on its heading, with one line per plugin and command', async () => {
    const { feed, read } = richLines(logLevel.info)

    await run(feed)

    expect(read()).toEqual(
      expect.arrayContaining([
        'Parsed spec  Pet Store · 6 schemas · 7 operations · Nms',
        'Ran 1 plugin  Nms',
        '✓ plugin-ts  Nms',
        'Wrote 1 file  Nms',
        'Formatted  oxfmt · Nms',
        '│ Finished in Nms',
      ]),
    )
    expect(read()).not.toContain('src/gen/pet.ts')
  })

  it('adds the written paths and the formatter command line with --verbose', async () => {
    const { feed, read } = richLines(logLevel.verbose)

    await run(feed)

    expect(read()).toEqual(expect.arrayContaining([path.join('src', 'gen', 'pet.ts'), `✓ oxfmt ${path.join('src', 'gen')}  Nms`]))
  })

  it('prints a message once when it arrives while files are written', async () => {
    const { feed, read } = richLines(logLevel.info)

    await run(feed, { betweenSteps: { type: 'kubb:message', data: { level: 'info', message: 'Barrel written' } } })

    expect(read().filter((line) => line.includes('Barrel written'))).toHaveLength(1)
  })

  it('fails the parse step under the summary when the run ends in it', async () => {
    const { feed, read } = richLines(logLevel.info)

    await feed.start(config)
    await feed.end({ errors: 1 })

    expect(read().at(-1)).toBe('✗ Parsing spec failed')
  })

  it('shows how many nodes the plugins visited', async () => {
    const { feed, read } = richLines(logLevel.info)

    await run(feed, { duringPlugins: { type: 'kubb:step:progress', data: { step: 'plugins', nodes: { completed: 4, total: 13 } } } })

    expect(read().filter((line) => line.endsWith('nodes'))).toStrictEqual(['Running plugins  4/13 nodes'])
  })
})
