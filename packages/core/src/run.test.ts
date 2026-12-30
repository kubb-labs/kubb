import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { KubbEvent, KubbEventInput } from './kubbEvents.ts'
import { createRun, getEventSource } from './run.ts'
import type { Config } from './types.ts'

const MAX_QUEUED = 1_024
const warning = (message: string): KubbEventInput => ({ type: 'kubb:message', data: { level: 'warn', message } })
const progress: KubbEventInput = { type: 'kubb:step:progress', data: { step: 'files', completed: 1, total: 2 } }
const start: KubbEventInput = { type: 'kubb:run:start', data: { command: 'generate' } }

async function emitted({ events, source }: { events: Array<KubbEventInput>; source?: Config }): Promise<Array<KubbEvent>> {
  const run = createRun({ id: 'run-1' })
  for (const event of events) run.emit(event, source)
  run.close()

  return Array.fromAsync(run.events)
}

describe('createRun', () => {
  it('sends each event with the run id and the time', async () => {
    const before = Date.now()
    const [event] = await emitted({ events: [warning('one')] })

    expect(event).toStrictEqual({
      run: { id: 'run-1' },
      timestamp: expect.any(Number),
      type: 'kubb:message',
      data: { level: 'warn', message: 'one' },
    })
    expect(event?.timestamp).toBeGreaterThanOrEqual(before)
  })

  it('leaves out a field without a value, so the event equals its own JSON', async () => {
    const events = await emitted({ events: [{ type: 'kubb:run:start', data: { command: 'generate', name: undefined, plugins: 2 } }] })

    expect(events[0]?.data).toStrictEqual({ command: 'generate', plugins: 2 })
    expect(JSON.parse(JSON.stringify(events))).toStrictEqual(events)
  })

  it('cleans every text a plugin or a tool wrote, and cuts the query from a URL in a message', async () => {
    const root = path.resolve('/srv/app')
    const text = `\u001B[1m${path.join(root, 'api.yaml')} in ${root}\u001B[22m`
    const [, message, step, command] = await emitted({
      source: { root } as Config,
      events: [
        start,
        {
          type: 'kubb:message',
          data: { level: 'warn', message: 'Cannot fetch https://user:secret@kubb.dev/api.yaml?token=secret', info: text },
        },
        { type: 'kubb:step:done', data: { step: 'parse', title: text } },
        { type: 'kubb:action:start', data: { kind: 'command', command: text, args: [path.join(root, 'src/gen'), '--write'] } },
      ],
    })

    expect(message?.data).toStrictEqual({ level: 'warn', message: 'Cannot fetch https://kubb.dev/api.yaml', info: 'api.yaml in .' })
    expect(step?.data).toStrictEqual({ step: 'parse', title: 'api.yaml in .' })
    expect(command?.data).toStrictEqual({ kind: 'command', command: 'api.yaml in .', args: [path.join('src/gen'), '--write'] })
  })

  it('drops only lossy events once the queue is nearly full', async () => {
    const run = createRun()
    for (let index = 0; index < MAX_QUEUED; index++) run.emit(progress)
    run.emit(warning('kept'))
    run.close()
    const events = await Array.fromAsync(run.events)

    expect(events.length).toBeLessThan(MAX_QUEUED)
    expect(events.at(-1)).toMatchObject({ data: { message: 'kept' } })
  })

  it('fails the reader, not the sender, once the queue is full', async () => {
    const run = createRun()
    for (let index = 0; index < MAX_QUEUED * 3; index++) run.emit(warning('unread'))

    await expect(Array.fromAsync(run.events)).rejects.toThrow('The event stream exceeded 1024 queued events')
  })
})

describe('getEventSource', () => {
  it('returns the object an event was made from, and nothing for an event read from JSON', async () => {
    const source = { root: path.resolve('/srv/app') } as Config
    const [event] = await emitted({ events: [start], source })
    if (event?.type !== 'kubb:run:start') throw new Error('Expected kubb:run:start')

    expect(getEventSource(event)).toBe(source)
    expect(getEventSource(JSON.parse(JSON.stringify(event)))).toBeUndefined()
    expect(JSON.stringify(event)).not.toContain('root')
  })
})
