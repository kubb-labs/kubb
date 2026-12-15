import { describe, expect, expectTypeOf, it } from 'vitest'
import { createMemo, type MemoValue } from './memo.ts'

declare global {
  namespace Kubb {
    interface MemoRegistry {
      'plugin-memo-core:cyclic': Set<string>
    }
  }
}

describe('MemoValue', () => {
  it('resolves a full-key slot and its rest before the prefix lookup', () => {
    expectTypeOf<MemoValue<'plugin-memo-core:cyclic'>>().toEqualTypeOf<Set<string>>()
    expectTypeOf<MemoValue<'plugin-memo-core:cyclic:Pet'>>().toEqualTypeOf<Set<string>>()
    expectTypeOf<MemoValue<'name:Pet'>>().toEqualTypeOf<string>()
    expectTypeOf<MemoValue<'unknown:Pet'>>().toEqualTypeOf<unknown>()
    expectTypeOf<MemoValue<'plugin-memo-core:cyclic' | 'name:Pet'>>().toEqualTypeOf<Set<string> | string>()
  })

  it('types get and set by the slot', () => {
    const memo = createMemo(new Map())

    expectTypeOf(memo.get('plugin-memo-core:cyclic')).toEqualTypeOf<Set<string> | undefined>()
    // @ts-expect-error wrong value type for the slot
    memo.set('plugin-memo-core:cyclic', 1)
  })
})

describe('createMemo', () => {
  it('computes a value once with compute and still answers a direct call', () => {
    const memo = createMemo(new Map())
    let runs = 0
    const compute = () => {
      runs++
      return 'value'
    }

    expect(memo.compute('name:Pet', compute)).toBe('value')
    expect(memo.compute('name:Pet', compute)).toBe('value')
    expect(memo('name:Pet', compute)).toBe('value')
    expect(runs).toBe(1)
    expect(memo.has('name:Pet')).toBe(true)
  })
})
