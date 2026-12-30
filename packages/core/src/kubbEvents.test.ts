import { describe, expect, expectTypeOf, it } from 'vitest'
import * as z from 'zod/mini'
import { isLossy, type KubbEventPayloads, type SerializedEvent } from './kubbEvents.ts'
import { kubbEventSchema, type payloadSchemas } from './kubbEventSchema.ts'

describe('payloadSchemas', () => {
  it('describes every payload type exactly', () => {
    expectTypeOf<{ [TType in keyof typeof payloadSchemas]: z.infer<(typeof payloadSchemas)[TType]> }>().toEqualTypeOf<KubbEventPayloads>()
  })
})

describe('schemas/kubb-event.json', () => {
  it('is generated from the event schema', async () => {
    // `input` leaves the objects open, so an event with a field of a later version still validates.
    const generated = z.toJSONSchema(kubbEventSchema, { target: 'draft-07', io: 'input' })

    await expect(`${JSON.stringify(generated, null, 2)}\n`).toMatchFileSnapshot('../schemas/kubb-event.json')
  })
})

describe('isLossy', () => {
  const lossy: Array<SerializedEvent> = [
    { type: 'kubb:step:progress', data: { step: 'files' } },
    { type: 'kubb:message', data: { level: 'info', message: 'info' } },
    { type: 'kubb:message', data: { level: 'success', message: 'success' } },
  ]
  const kept: Array<SerializedEvent> = [
    { type: 'kubb:message', data: { level: 'warn', message: 'warn' } },
    { type: 'kubb:message', data: { level: 'error', message: 'error' } },
    { type: 'kubb:action:output', data: { id: 'id', line: 'line' } },
    { type: 'kubb:result', data: { duration: 0, status: 'success' } },
  ]

  it('drops progress and messages that report no problem', () => {
    expect(lossy.map(isLossy)).toStrictEqual([true, true, true])
    expect(kept.map(isLossy)).toStrictEqual([false, false, false, false])
  })
})
