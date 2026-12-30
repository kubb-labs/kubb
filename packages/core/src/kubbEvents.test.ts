import { describe, expect, expectTypeOf, it } from 'vitest'
import { eventName, isLossy, type KubbEventInput, type KubbEventType } from './kubbEvents.ts'

describe('eventName', () => {
  it('names every event', () => {
    expectTypeOf(Object.values(eventName)).toEqualTypeOf<Array<KubbEventType>>()
  })
})

describe('isLossy', () => {
  const lossy: Array<KubbEventInput> = [
    { type: 'kubb:step:progress', data: { step: 'files' } },
    { type: 'kubb:message', data: { level: 'info', message: 'info' } },
  ]
  const kept: Array<KubbEventInput> = [
    { type: 'kubb:message', data: { level: 'warn', message: 'warn' } },
    { type: 'kubb:diagnostic', data: { code: 'KUBB_UNKNOWN', severity: 'error', message: 'error' } },
    { type: 'kubb:action:output', data: { id: 'id', line: 'line' } },
    { type: 'kubb:run:done', data: { duration: 0, fileCount: 0, warnings: 0, status: 'success' } },
  ]

  it('drops progress and info messages', () => {
    expect(lossy.map(isLossy)).toStrictEqual([true, true])
    expect(kept.map(isLossy)).toStrictEqual([false, false, false, false])
  })
})
