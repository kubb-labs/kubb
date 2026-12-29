import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Hookable, type KubbHooks, logLevel } from '@kubb/core'
import { describe, expect, it, vi } from 'vitest'
import { createRichLines } from '../../__tests__/richLines.ts'
import { createPlainWriter } from '../plainWriter.ts'
import { installLogger } from './index.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: { path: './petStore.yaml' }, output: { path: './src/gen' }, plugins: [] }

/** Fires the hooks of one run through the timeline, up to the end of the format step. */
async function run(
  hooks: Hookable<KubbHooks>,
  { betweenSteps, duringPlugins }: { betweenSteps?: () => unknown; duringPlugins?: () => unknown } = {},
): Promise<void> {
  const call = <TName extends keyof KubbHooks>(name: TName, ctx?: unknown) => hooks.callHook(name, ...([ctx] as unknown as KubbHooks[TName]))
  await call('kubb:generation:start', { config })
  await call('kubb:build:start', { config, adapter: { name: 'oas' }, meta: { title: 'Pet Store' }, nodeCounts: { schemas: 6, operations: 7 } })
  await call('kubb:plugin:start', { plugin: { name: 'plugin-ts' } })
  await duringPlugins?.()
  await call('kubb:plugin:end', { plugin: { name: 'plugin-ts' }, duration: 12, success: true })
  await call('kubb:plugins:end', { config, files: [] })
  const file = { path: path.join(root, 'src', 'gen', 'pet.ts') }
  await call('kubb:files:processing:start', { files: [file] })
  await betweenSteps?.()
  await call('kubb:files:processing:update', { files: [{ file, processed: 1, total: 1, percentage: 100, config }] })
  await call('kubb:files:processing:end', { files: [file], unchanged: 0 })
  await call('kubb:format:start')
  await call('kubb:info', { message: 'Auto-detected formatter: oxfmt' })
  await call('kubb:command:start', { id: 'a', command: 'oxfmt', args: [path.join(root, 'src', 'gen')] })
  await call('kubb:command:line', { id: 'a', line: 'Finished in 3ms' })
  await call('kubb:command:end', { id: 'a', command: 'oxfmt', args: [path.join(root, 'src', 'gen')], success: true, error: null })
  await call('kubb:format:end')
}

/** The rich view as a person reads it, with the durations that change between runs replaced by `Nms`. */
function richLines(level: number) {
  const hooks = new Hookable<KubbHooks>()
  const lines: Array<string> = []
  installLogger({ hooks, logLevel: level, writer: createRichLines((line) => lines.push(line)) })
  const read = () =>
    lines.flatMap((line) => stripVTControlCharacters(line).split('\n')).map((line) => line.replace(/^\[\d\d:\d\d:\d\d\] /, '').replace(/\d+ms/g, 'Nms'))
  return { hooks, read }
}

describe('createTimelineView', () => {
  describe('in the rich view', () => {
    it('ends each step on its heading, with one line per plugin and command', async () => {
      const { hooks, read } = richLines(logLevel.info)

      await run(hooks)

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
      const { hooks, read } = richLines(logLevel.verbose)

      await run(hooks)

      expect(read()).toEqual(expect.arrayContaining([path.join('src', 'gen', 'pet.ts'), `✓ oxfmt ${path.join('src', 'gen')}  Nms`]))
    })

    it('prints a message once when it arrives while files are written', async () => {
      const { hooks, read } = richLines(logLevel.info)

      await run(hooks, { betweenSteps: () => hooks.callHook('kubb:info', { message: 'Barrel written' }) })

      expect(read().filter((line) => line.includes('Barrel written'))).toHaveLength(1)
    })

    it('shows how many nodes the plugins visited, with one draw per frame', async () => {
      const { hooks, read } = richLines(logLevel.info)
      // Both events land in one redraw interval, however slow the test runs.
      using _now = vi.spyOn(Date, 'now').mockReturnValue(1_000)

      await run(hooks, {
        async duringPlugins() {
          await hooks.callHook('kubb:plugins:progress', { completed: 1, total: 13 })
          await hooks.callHook('kubb:plugins:progress', { completed: 2, total: 13 })
        },
      })

      expect(read().filter((line) => line.endsWith('nodes'))).toStrictEqual(['Running plugins  1/13 nodes'])
    })
  })

  describe('outside the rich view', () => {
    it('does not listen for command output, so core does not stream it', () => {
      const hooks = new Hookable<KubbHooks>()
      installLogger({ hooks, logLevel: logLevel.info, writer: createPlainWriter(() => {}) })

      expect(hooks.listenerCount('kubb:command:line')).toBe(0)
    })
  })
})
