import { describe, expect, it } from 'vitest'
import { isLossy, type KubbEventInput } from './kubbEvents.ts'

describe('isLossy', () => {
  const lossy: Array<KubbEventInput> = [
    { type: 'kubb:step:progress', data: { step: 'files' } },
    { type: 'kubb:message', data: { level: 'info', message: 'info' } },
    { type: 'kubb:message', data: { level: 'success', message: 'success' } },
  ]
  const kept: Array<KubbEventInput> = [
    { type: 'kubb:message', data: { level: 'warn', message: 'warn' } },
    { type: 'kubb:message', data: { level: 'error', message: 'error' } },
    { type: 'kubb:action:output', data: { id: 'id', line: 'line' } },
    { type: 'kubb:run:done', data: { duration: 0, status: 'success' } },
  ]

  it('drops progress and messages that report no problem', () => {
    expect(lossy.map(isLossy)).toStrictEqual([true, true, true])
    expect(kept.map(isLossy)).toStrictEqual([false, false, false, false])
  })
})
