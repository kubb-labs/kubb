import { type Config, createRun, eventName, type KubbEventInput } from '@kubb/core'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { type RunnerEvent, RunnerEvents, type StudioEventPayloads } from './runner-events.ts'

const MAX_QUEUED = 1_024
const warning: KubbEventInput = { type: 'kubb:message', data: { level: 'warn', message: 'careful' } }

describe('RunnerEvents', () => {
  it('sends the events of a run to Studio and to the host', async () => {
    const events = new RunnerEvents()
    const run = createRun({ id: 'run-1' })
    const stream = events.relay({ run, result: Promise.resolve() })
    run.emit(warning)
    run.close()
    const studio = await Array.fromAsync(stream)
    events.close()

    expect(studio).toMatchObject([{ ...warning, run: { id: 'run-1' } }])
    expect(await Array.fromAsync(events.stream)).toStrictEqual(studio)
  })

  it('keeps sending a run to Studio when the host reads nothing', async () => {
    const run = createRun()
    const reading = Array.fromAsync(new RunnerEvents().relay({ run, result: Promise.resolve() }))
    for (let index = 0; index < MAX_QUEUED * 2; index++) {
      run.emit(warning)
      if (index % 100 === 0) await new Promise(setImmediate)
    }
    run.close()

    await expect(reading).resolves.toHaveLength(MAX_QUEUED * 2)
  })

  it('rejects the stream of a run that ends with an error, after the events before it', async () => {
    const run = createRun()
    const reader = new RunnerEvents().relay({ run, result: Promise.reject(new Error('broken spec')) }).getReader()
    const reading = reader.read()
    run.emit(warning)
    run.close()

    await expect(reading).resolves.toMatchObject({ value: warning })
    await expect(reader.read()).rejects.toThrow('broken spec')
  })

  it('ends the stream of a canceled run at once, while the build still stops', async () => {
    const run = createRun()
    const reading = new RunnerEvents()
      .relay({ run, result: new Promise(() => {}) })
      .getReader()
      .read()
    run.cancel(new Error('Generation canceled'))

    await expect(reading).rejects.toBeUndefined()
  })
})

describe('event types', () => {
  type EventOf<TType extends RunnerEvent['type']> = Extract<RunnerEvent, { type: TType }>

  it('adds the names of the connection to `eventName`, with their types', () => {
    expect(eventName).toMatchObject({
      studioConnected: 'studio:connected',
      studioDisconnected: 'studio:disconnected',
      studioRequestDone: 'studio:request:done',
      studioMessage: 'studio:message',
    })
    expectTypeOf<(typeof eventName)[keyof typeof eventName]>().toEqualTypeOf<RunnerEvent['type']>()
  })

  it('types the events of the connection and of a run by their type', () => {
    expectTypeOf<EventOf<'studio:connected'>['data']>().toEqualTypeOf<StudioEventPayloads['studio:connected']>()
    expectTypeOf<EventOf<'studio:disconnected'>['data']>().toEqualTypeOf<StudioEventPayloads['studio:disconnected']>()
    expectTypeOf<EventOf<'studio:request:done'>['data']>().toEqualTypeOf<StudioEventPayloads['studio:request:done']>()
    expectTypeOf<EventOf<'studio:message'>['data']>().toEqualTypeOf<StudioEventPayloads['studio:message']>()
    expectTypeOf<EventOf<'kubb:run:start'>['source']>().toEqualTypeOf<Config | undefined>()
  })

  it('takes only the data of the event', () => {
    const { emit } = new RunnerEvents()

    expectTypeOf(emit<'studio:message'>).toBeCallableWith('studio:message', { level: 'warn', message: 'careful' })
    // @ts-expect-error A message has no `code`.
    expectTypeOf(emit<'studio:message'>).toBeCallableWith('studio:message', { code: 1006, reason: '' })
  })
})
