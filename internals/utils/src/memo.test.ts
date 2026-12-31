import { describe, expect, it, vi } from 'vitest'
import { BoundedMap, memo } from './memo.ts'

describe('memo', () => {
  it('computes once per key with a WeakMap (object keys)', () => {
    const store = new WeakMap<{ v: number }, number>()
    const a = { v: 1 }
    const b = { v: 2 }
    const compute = vi.fn((obj: { v: number }) => obj.v * 10)

    expect(memo(store, a, () => compute(a))).toBe(10)
    expect(memo(store, a, () => compute(a))).toBe(10)
    expect(memo(store, b, () => compute(b))).toBe(20)
    expect(compute).toHaveBeenCalledTimes(2)
  })

  it('treats a cached undefined as a hit', () => {
    const store = new Map<string, undefined>()
    const compute = vi.fn(() => undefined)

    expect(memo(store, 'k', compute)).toBeUndefined()
    expect(memo(store, 'k', compute)).toBeUndefined()
    expect(compute).toHaveBeenCalledTimes(1)
  })
})

describe('BoundedMap', () => {
  it('keeps only the last entry with max 1', () => {
    const store = new BoundedMap<string, number>(1)
    const compute = vi.fn((key: string) => key.length)

    memo(store, 'aa', () => compute('aa'))
    memo(store, ['a', 'a'].join(''), () => compute('aa'))
    memo(store, 'bbb', () => compute('bbb'))
    memo(store, 'aa', () => compute('aa'))
    expect(compute.mock.calls).toStrictEqual([['aa'], ['bbb'], ['aa']])
  })

  it('empties itself before the new key that would pass max', () => {
    const store = new BoundedMap<string, number>(2)
    const compute = vi.fn(() => 1)

    memo(store, 'a', compute)
    memo(store, 'b', compute)
    memo(store, 'a', compute)
    expect(compute).toHaveBeenCalledTimes(2)

    memo(store, 'c', compute)
    expect(store.has('a')).toBe(false)
    expect(store.has('c')).toBe(true)
  })

  it('keeps its entries when a stored key is set again', () => {
    const store = new BoundedMap<string, number>(2)
    store.set('a', 1).set('b', 2).set('a', 3)

    expect([...store]).toStrictEqual([
      ['a', 3],
      ['b', 2],
    ])
  })
})
