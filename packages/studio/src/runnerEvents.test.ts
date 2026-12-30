import { createRun, eventName, type KubbEventInput, type KubbEventType } from '@kubb/core'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { createRunnerEvents, type StudioEventPayloads } from './runnerEvents.ts'

const MAX_QUEUED = 1_024
const warning: KubbEventInput = { type: 'kubb:message', data: { level: 'warn', message: 'careful' } }

describe('eventName', () => {
  it('has the name of every event of the connection', () => {
    const studio = Object.values(eventName).filter((name) => name.startsWith('studio:'))

    expectTypeOf<Exclude<(typeof eventName)[keyof typeof eventName], KubbEventType>>().toEqualTypeOf<keyof StudioEventPayloads>()
    expect(studio).toStrictEqual(['studio:connected', 'studio:disconnected', 'studio:reconnecting', 'studio:request:done', 'studio:message'])
  })
})

describe('createRunnerEvents', () => {
  it('sends an event of the connection without a run and without the fields that have no value', async () => {
    const events = createRunnerEvents()
    events.emit('studio:request:done', { request: 'generate', info: '1 plugin', requestedBy: undefined, status: 'success' })
    events.close()

    expect(await Array.fromAsync(events.stream)).toStrictEqual([
      { type: 'studio:request:done', data: { request: 'generate', info: '1 plugin', status: 'success' }, timestamp: expect.any(Number) },
    ])
  })

  it('sends the events of a run to Studio and to the host', async () => {
    const events = createRunnerEvents()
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
    const reading = Array.fromAsync(createRunnerEvents().relay({ run, result: Promise.resolve() }))
    for (let index = 0; index < MAX_QUEUED * 2; index++) {
      run.emit(warning)
      if (index % 100 === 0) await new Promise(setImmediate)
    }
    run.close()

    await expect(reading).resolves.toHaveLength(MAX_QUEUED * 2)
  })

  it('rejects the stream of a run that ends with an error, after the events before it', async () => {
    const run = createRun()
    const reader = createRunnerEvents()
      .relay({ run, result: Promise.reject(new Error('broken spec')) })
      .getReader()
    const reading = reader.read()
    run.emit(warning)
    run.close()

    await expect(reading).resolves.toMatchObject({ value: warning })
    await expect(reader.read()).rejects.toThrow('broken spec')
  })

  it('fails only the stream of a run that sends too many events at once', async () => {
    const run = createRun()
    const stream = createRunnerEvents().relay({ run, result: Promise.resolve() })
    for (let index = 0; index < MAX_QUEUED * 2; index++) run.emit(warning)

    await expect(Array.fromAsync(stream)).rejects.toThrow('exceeded 1024 queued events')
    expect(run.signal.aborted).toBe(false)
  })

  it('ends the stream of a canceled run at once, while the build still stops', async () => {
    const run = createRun()
    const reading = createRunnerEvents()
      .relay({ run, result: new Promise(() => {}) })
      .getReader()
      .read()
    run.cancel(new Error('Generation canceled'))

    await expect(reading).rejects.toBeUndefined()
  })
})
