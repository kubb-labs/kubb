import { describe, expectTypeOf, it } from 'vitest'
import type { KubbEventType, kubbEventTypes } from './protocol.ts'

describe('kubbEventTypes', () => {
  it('lists every event a run sends', () => {
    expectTypeOf<(typeof kubbEventTypes)[number]>().toEqualTypeOf<KubbEventType>()
  })
})
