import { setTimeout as delay } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { createEventQueue } from '@internals/utils'
import { createEventReader } from './eventReader.ts'

describe('createEventReader', () => {
  it('catches up with every event sent so far, one at a time and in order', async () => {
    const queue = createEventQueue<string>({ isLossy: () => false })
    const seen: Array<string> = []
    const reader = createEventReader({
      events: queue.stream,
      handle: async (event) => {
        await delay(1)
        seen.push(event)
      },
    })
    for (const event of ['a', 'b', 'c']) queue.push(event)

    await reader.caughtUp()

    expect(seen).toStrictEqual(['a', 'b', 'c'])
  })

  it('reports a handler that throws to whoever waits for it', async () => {
    const queue = createEventQueue<string>({ isLossy: () => false })
    const reader = createEventReader({ events: queue.stream, handle: () => Promise.reject(new Error('cannot print')) })
    queue.push('a')

    await expect(reader.done).rejects.toThrow('cannot print')
    await expect(reader.caughtUp()).rejects.toThrow('cannot print')
  })

  it('reports a handler that throws at once and a stream that fails while the caller catches up', async () => {
    const queue = createEventQueue<string>({ isLossy: () => false })
    const failed = createEventQueue<string>({ isLossy: () => false })
    const throwing = createEventReader({
      events: queue.stream,
      handle: () => {
        throw new Error('cannot print')
      },
    })
    const cut = createEventReader({ events: failed.stream, handle: () => {} })
    queue.push('a')
    failed.fail(new Error('too many events'))

    await expect(throwing.caughtUp()).rejects.toThrow('cannot print')
    await expect(cut.caughtUp()).rejects.toThrow('too many events')
  })
})
