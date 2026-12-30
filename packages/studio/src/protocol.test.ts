import { describe, expect, expectTypeOf, it } from 'vitest'
import { formatFileRow, type KubbEventType, type kubbEventTypes } from './protocol.ts'

describe('kubbEventTypes', () => {
  it('lists every event a run sends', () => {
    expectTypeOf<(typeof kubbEventTypes)[number]>().toEqualTypeOf<KubbEventType>()
  })
})

describe('formatFileRow', () => {
  it('pads the status so the paths line up, and prints the line counts', () => {
    expect(formatFileRow({ path: 'src/gen/tag.ts', status: 'added', additions: 2, deletions: 0 })).toBe('added     src/gen/tag.ts  +2 -0')
  })
})
