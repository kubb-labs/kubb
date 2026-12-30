import type { KubbEventInput } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createRunnerEvents } from './runnerEvents.ts'

const MAX_QUEUED = 1_024
const warning: KubbEventInput = { type: 'kubb:message', data: { level: 'warn', message: 'careful' } }

describe('createRunnerEvents', () => {
  it('sends an event of the connection without a run and without the fields that have no value', async () => {
    const events = createRunnerEvents()
    events.emit('studio:request:end', { request: 'generate', info: '1 plugin', requestedBy: undefined, success: true })
    events.close()

    expect(await Array.fromAsync(events.stream)).toStrictEqual([
      { type: 'studio:request:end', data: { request: 'generate', info: '1 plugin', success: true }, timestamp: expect.any(Number) },
    ])
  })

  it('sends the events of a run to Studio and to the host', async () => {
    const events = createRunnerEvents()
    const relay = events.startRun({ runId: 'run-1', debug: false })
    relay.run.emit(warning)
    await relay.close()
    events.close()

    const [studio, host] = await Promise.all([Array.fromAsync(relay.stream), Array.fromAsync(events.stream)])

    expect(studio).toMatchObject([{ ...warning, run: { id: 'run-1' }, seq: 0 }])
    expect(host).toStrictEqual(studio)
  })

  it('keeps sending a run to Studio when the host reads nothing', async () => {
    const events = createRunnerEvents()
    const relay = events.startRun({ runId: 'run-1', debug: false })
    const reading = Array.fromAsync(relay.stream)
    for (let index = 0; index < MAX_QUEUED * 2; index++) {
      relay.run.emit(warning)
      if (index % 100 === 0) await new Promise(setImmediate)
    }
    await relay.close()

    await expect(reading).resolves.toHaveLength(MAX_QUEUED * 2)
  })

  it('rejects the stream of a run that ends with an error, after the events before it', async () => {
    const relay = createRunnerEvents().startRun({ runId: 'run-1', debug: false })
    const reader = relay.stream.getReader()
    const reading = reader.read()
    relay.run.emit(warning)
    await relay.close(new Error('broken spec'))

    await expect(reading).resolves.toMatchObject({ value: warning })
    await expect(reader.read()).rejects.toThrow('broken spec')
  })

  it('fails only the stream of a run that sends too many events at once', async () => {
    const relay = createRunnerEvents().startRun({ runId: 'run-1', debug: false })
    for (let index = 0; index < MAX_QUEUED * 2; index++) relay.run.emit(warning)
    await new Promise(setImmediate)

    await expect(relay.close()).resolves.toBeUndefined()
    await expect(Array.fromAsync(relay.stream)).rejects.toThrow('exceeded 1024 queued events')
  })

  it('stops the build of a canceled run', () => {
    const relay = createRunnerEvents().startRun({ runId: 'run-1', debug: false })
    relay.cancel(new Error('Generation canceled'))

    expect(relay.run.signal.reason).toStrictEqual(new Error('Generation canceled'))
  })
})
