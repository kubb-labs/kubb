import { describe, expect, it } from 'vitest'
import { inParallel } from './promise.ts'

describe('inParallel', () => {
  it.each([0, 1.5])('rejects a limit of %s instead of running nothing', async (limit) => {
    const run = async () => {}

    await expect(inParallel({ items: [1], limit, run })).rejects.toThrow(RangeError)
  })

  it('keeps at most `limit` items in flight', async () => {
    let inFlight = 0
    let peak = 0

    await inParallel({
      items: Array.from({ length: 20 }, (_, i) => i),
      limit: 3,
      run: async () => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await new Promise((done) => setTimeout(done, 1))
        inFlight--
      },
    })

    expect(peak).toBe(3)
  })

  it('hands the next item to whichever worker frees up first', async () => {
    const order: Array<number> = []

    // The first item is slow, so a single-file-at-a-time loop would finish in input order.
    await inParallel({
      items: [20, 1, 1],
      limit: 2,
      run: async (delay) => {
        await new Promise((done) => setTimeout(done, delay))
        order.push(delay)
      },
    })

    expect(order).toStrictEqual([1, 1, 20])
  })

  it('starts no new item after the first failure', async () => {
    const started: Array<number> = []

    await expect(
      inParallel({
        items: [0, 1, 2, 3, 4],
        limit: 2,
        run: async (item) => {
          started.push(item)
          await new Promise((done) => setTimeout(done, item === 0 ? 1 : 10))
          if (item === 0) throw new Error('write failed')
        },
      }),
    ).rejects.toThrow('write failed')
    await new Promise((done) => setTimeout(done, 30))

    expect(started).toStrictEqual([0, 1])
  })
})
