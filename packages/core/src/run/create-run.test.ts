import path from 'node:path'
import { describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { Diagnostic, ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import type { FinishedCommand } from '../output/run-command.ts'
import type { eventName, KubbEventInput, KubbEventPayloads, KubbEventType } from './events.ts'
import { createRun, type RunEvent } from './create-run.ts'
import type { Config } from '../config/config.ts'

const MAX_QUEUED = 1_024
const warning = (message: string): KubbEventInput => ({ type: 'kubb:message', data: { level: 'warn', message } })
const progress: KubbEventInput = { type: 'kubb:step:progress', data: { step: 'files', completed: 1, total: 2 } }
const start = { type: 'kubb:run:start', data: {} } as const

async function emitted({ events, source }: { events: Array<KubbEventInput>; source?: Config }): Promise<Array<RunEvent>> {
  const run = createRun({ id: 'run-1' })
  for (const event of events) run.emit(event, source)
  run.close()

  return Array.fromAsync(run.events)
}

describe('createRun', () => {
  it('sends each event with its own run id and time, also one of another run', async () => {
    const before = Date.now()
    const other = { ...warning('one'), run: { id: 'old' }, timestamp: 0 }
    const [event] = await emitted({ events: [other] })

    expect(event).toStrictEqual({
      run: { id: 'run-1' },
      timestamp: expect.any(Number),
      type: 'kubb:message',
      data: { level: 'warn', message: 'one' },
    })
    expect(event?.timestamp).toBeGreaterThanOrEqual(before)
  })

  it('leaves out a field without a value, so the event equals its own JSON', async () => {
    const events = await emitted({ events: [{ type: 'kubb:step:progress', data: { step: 'files', completed: undefined, total: 2 } }] })

    expect(events[0]?.data).toStrictEqual({ step: 'files', total: 2 })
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
          data: { level: 'warn', message: 'Cannot fetch https://user:secret@kubb.dev/api.yaml?token=secret' },
        },
        { type: 'kubb:step:done', data: { step: 'parse', title: text } },
        { type: 'kubb:action:start', data: { kind: 'command', id: '1', command: text, args: [path.join(root, 'src/gen'), '--write'] } },
      ],
    })

    expect(message?.data).toStrictEqual({ level: 'warn', message: 'Cannot fetch https://kubb.dev/api.yaml' })
    expect(step?.data).toStrictEqual({ step: 'parse', title: 'api.yaml in .' })
    expect(command?.data).toStrictEqual({ kind: 'command', id: '1', command: 'api.yaml in .', args: [path.join('src/gen'), '--write'] })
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

describe('event.source', () => {
  it('is the object an event was made from, and stays out of JSON and copies', async () => {
    const source = { root: path.resolve('/srv/app') } as Config
    const [event] = await emitted({ events: [start], source })
    if (event?.type !== 'kubb:run:start') throw new Error('Expected kubb:run:start')

    expect(event.source).toBe(source)
    expect(JSON.stringify(event)).not.toContain('root')
    expect({ ...event }).not.toHaveProperty('source')
    expect(structuredClone(event)).not.toHaveProperty('source')
  })
})

describe('event types', () => {
  type EventOf<TType extends KubbEventType> = Extract<RunEvent, { type: TType }>

  it('has one name for each event', () => {
    expectTypeOf<(typeof eventName)[keyof typeof eventName]>().toEqualTypeOf<KubbEventType>()
  })

  it('types the data and the source of an event by its type', () => {
    expectTypeOf<EventOf<'kubb:diagnostic'>['data']>().toEqualTypeOf<KubbEventPayloads['kubb:diagnostic']>()
    expectTypeOf<EventOf<'kubb:run:start'>['source']>().toEqualTypeOf<Config | undefined>()
    expectTypeOf<EventOf<'kubb:diagnostic'>['source']>().toEqualTypeOf<ProblemDiagnostic | undefined>()
    expectTypeOf<EventOf<'kubb:action:done'>['source']>().toEqualTypeOf<FinishedCommand | undefined>()
    expectTypeOf<EventOf<'kubb:run:done'>['source']>().toEqualTypeOf<{ config: Config; diagnostics: Array<Diagnostic> } | undefined>()
    expectTypeOf<EventOf<'kubb:message'>['source']>().toEqualTypeOf<undefined>()
  })

  it('takes only the data and the source of the event', () => {
    const { emit } = createRun()
    const data: KubbEventPayloads['kubb:message'] = { level: 'info', message: 'one' }

    expectTypeOf(emit<'kubb:run:start'>).toBeCallableWith(start, {} as Config)
    // @ts-expect-error `loud` is no level.
    expectTypeOf(emit<'kubb:message'>).toBeCallableWith({ type: 'kubb:message', data: { level: 'loud', message: 'one' } })
    // @ts-expect-error A message is made from no object.
    expectTypeOf(emit<'kubb:message'>).toBeCallableWith({ type: 'kubb:message', data }, {} as Config)
    // @ts-expect-error A finished command is the source of `kubb:action:done`.
    expectTypeOf(emit<'kubb:run:start'>).toBeCallableWith(start, {} as FinishedCommand)
  })
})

describe('on', () => {
  const payload = { config: { root: '/srv/app' } as Config, files: [] }

  it('wraps a rejecting listener with the name and stops calling later listeners', async () => {
    const run = createRun()
    const cause = new Error('listener failed')
    const second = vi.fn()
    run.on('kubb:plugins:done', () => {
      throw cause
    })
    run.on('kubb:plugins:done', second)

    await expect(run.notify('kubb:plugins:done', payload)).rejects.toMatchObject({ message: 'Error in async listener for "kubb:plugins:done"', cause })
    expect(second).not.toHaveBeenCalled()
  })

  it('removes only the listener whose remover is called', async () => {
    const run = createRun()
    const removed = vi.fn()
    const kept = vi.fn()
    const remove = run.on('kubb:plugins:done', removed)
    run.on('kubb:plugins:done', kept)
    remove()

    await run.notify('kubb:plugins:done', payload)

    expect(removed).not.toHaveBeenCalled()
    expect(kept).toHaveBeenCalledWith(payload)
  })
})
