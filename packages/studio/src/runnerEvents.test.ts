import { createRun, type KubbEventInput } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createRunnerEvents } from './runnerEvents.ts'

const MAX_QUEUED = 1_024
const warning: KubbEventInput = { type: 'kubb:message', data: { level: 'warn', message: 'careful' } }

describe('createRunnerEvents', () => {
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
