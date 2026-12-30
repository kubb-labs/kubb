import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { KubbEvent, SerializedEvent } from './kubbEvents.ts'
import { createRun, getEventSource } from './run.ts'
import type { Config } from './types.ts'

const MAX_QUEUED = 1_024
const warning = (message: string): SerializedEvent => ({ type: 'kubb:message', data: { level: 'warn', message } })
const progress: SerializedEvent = { type: 'kubb:step:progress', data: { step: 'files', completed: 1, total: 2 } }
const start: SerializedEvent = { type: 'kubb:start', data: { command: 'generate' } }

async function emitted({ events, source, debug }: { events: Array<SerializedEvent>; source?: Config; debug?: boolean }): Promise<Array<KubbEvent>> {
  const run = createRun({ id: 'run-1', debug })
  for (const event of events) run.emit(event, source)
  run.close()

  return Array.fromAsync(run.events)
}

describe('createRun', () => {
  it('sends each event with the run id, its place in the run, and the time', async () => {
    const before = Date.now()
    const [first, second] = await emitted({ events: [warning('one'), warning('two')] })

    expect(first).toStrictEqual({
      seq: 0,
      run: { id: 'run-1' },
      timestamp: expect.any(Number),
      type: 'kubb:message',
      data: { level: 'warn', message: 'one' },
    })
    expect(second?.seq).toBe(1)
    expect(first?.timestamp).toBeGreaterThanOrEqual(before)
  })

  it('gives an event of another run its own id and place', async () => {
    const other = { ...warning('one'), run: { id: 'old' }, seq: 99, timestamp: 0 }
    const [event] = await emitted({ events: [other] })

    expect(event).toMatchObject({ run: { id: 'run-1' }, seq: 0, data: { message: 'one' } })
  })

  it('makes up a run id when none is given', () => {
    expect(createRun().id).toMatch(/^[\da-f]{8}-[\da-f-]{27}$/)
  })

  it('leaves out a field without a value, so the event equals its own JSON', async () => {
    const events = await emitted({ events: [{ type: 'kubb:start', data: { command: 'generate', name: undefined, plugins: 2, capabilities: [] } }] })

    expect(events[0]?.data).toStrictEqual({ command: 'generate', plugins: 2, capabilities: [] })
    expect(JSON.parse(JSON.stringify(events))).toStrictEqual(events)
  })

  it('strips terminal codes and cuts the project root from a text', async () => {
    const root = path.resolve('/srv/app')
    const [, message, command] = await emitted({
      source: { root } as Config,
      events: [
        start,
        warning(`\u001B[31mCannot read ${path.join(root, 'src/api.yaml')} in ${root}\u001B[39m`),
        { type: 'kubb:action:start', data: { kind: 'command', id: '1', command: 'oxfmt', args: [path.join(root, 'src/gen'), '--write'] } },
      ],
    })

    expect(message?.data).toStrictEqual({ level: 'warn', message: `Cannot read ${path.join('src/api.yaml')} in .` })
    expect(command?.data).toStrictEqual({ kind: 'command', id: '1', command: 'oxfmt', args: [path.join('src/gen'), '--write'] })
  })

  it('cleans every text a plugin or a tool wrote, and cuts the query from a URL in a message', async () => {
    const root = path.resolve('/srv/app')
    const text = `\u001B[1m${path.join(root, 'api.yaml')}\u001B[22m`
    const [, message, step, command] = await emitted({
      source: { root } as Config,
      events: [
        start,
        {
          type: 'kubb:message',
          data: { level: 'warn', message: 'Cannot fetch https://user:secret@kubb.dev/api.yaml?token=secret', info: text, details: [text] },
        },
        { type: 'kubb:step:start', data: { step: 'files', label: text } },
        { type: 'kubb:action:start', data: { kind: 'command', command: text } },
      ],
    })

    expect(message?.data).toStrictEqual({ level: 'warn', message: 'Cannot fetch https://kubb.dev/api.yaml', info: 'api.yaml', details: ['api.yaml'] })
    expect(step?.data).toStrictEqual({ step: 'files', label: 'api.yaml' })
    expect(command?.data).toStrictEqual({ kind: 'command', command: 'api.yaml' })
  })

  it('sends an error stack only for a debug run', async () => {
    const events: Array<SerializedEvent> = [
      { type: 'kubb:message', data: { level: 'error', message: 'boom', stack: 'Error: boom\n    at https://user:secret@kubb.dev/x' } },
    ]

    expect((await emitted({ events }))[0]?.data).toStrictEqual({ level: 'error', message: 'boom' })
    expect((await emitted({ events, debug: true }))[0]?.data).toMatchObject({ stack: expect.not.stringContaining('secret') })
  })

  it('drops only lossy events once the queue is nearly full, which leaves a gap in seq', async () => {
    const run = createRun()
    for (let index = 0; index < MAX_QUEUED; index++) run.emit(progress)
    run.emit(warning('kept'))
    run.close()
    const events = await Array.fromAsync(run.events)

    expect(events.length).toBeLessThan(MAX_QUEUED)
    expect(events.at(-1)).toMatchObject({ seq: MAX_QUEUED, data: { message: 'kept' } })
  })

  it('fails the reader, not the sender, once the queue is full', async () => {
    const run = createRun()
    for (let index = 0; index < MAX_QUEUED * 3; index++) run.emit(warning('unread'))

    await expect(Array.fromAsync(run.events)).rejects.toThrow('The event stream exceeded 1024 queued events')
  })

  it('aborts its signal with the reason it was canceled for', () => {
    const run = createRun()
    const reason = new Error('Stopped by the user')
    run.cancel(reason)

    expect(run.signal.aborted).toBe(true)
    expect(run.signal.reason).toBe(reason)
  })

  it('ignores an event after it was closed', async () => {
    const run = createRun()
    run.close()
    run.emit(warning('late'))

    expect(await Array.fromAsync(run.events)).toStrictEqual([])
  })
})

describe('getEventSource', () => {
  it('returns the object an event was made from, and nothing for an event read from JSON', async () => {
    const source = { root: path.resolve('/srv/app') } as Config
    const [event] = await emitted({ events: [start], source })
    if (event?.type !== 'kubb:start') throw new Error('Expected kubb:start')

    expect(getEventSource(event)).toBe(source)
    expect(getEventSource(JSON.parse(JSON.stringify(event)))).toBeUndefined()
    expect(JSON.stringify(event)).not.toContain('root')
  })
})
