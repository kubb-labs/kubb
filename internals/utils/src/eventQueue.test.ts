import { describe, expect, it } from 'vitest'
import { createEventQueue } from './eventQueue.ts'

const createQueue = () => createEventQueue<string>({ isLossy: (item) => item.startsWith('lossy') })
const pushMany = ({ queue, item, count }: { queue: ReturnType<typeof createQueue>; item: string; count: number }) => {
  for (let index = 0; index < count; index++) queue.push(item)
}

describe('createEventQueue', () => {
  it('hands over every item in order and ends once it is closed', async () => {
    const queue = createQueue()
    queue.push('a')
    queue.push('b')
    queue.close()
    queue.push('late')

    await expect(Array.fromAsync(queue.stream)).resolves.toStrictEqual(['a', 'b'])
  })

  it('drops lossy items once only the reserved places are left', async () => {
    const queue = createQueue()
    pushMany({ queue, item: 'lossy', count: 2_000 })
    pushMany({ queue, item: 'kept', count: 64 })
    queue.close()

    const items = await Array.fromAsync(queue.stream)

    expect(items).toHaveLength(1_024)
    expect(items.filter((item) => item === 'kept')).toHaveLength(64)
  })

  it('fails the stream, and not the sender, when an item finds the queue full', async () => {
    const queue = createQueue()
    pushMany({ queue, item: 'kept', count: 1_025 })

    await expect(Array.fromAsync(queue.stream)).rejects.toThrow('exceeded 1024 queued events')
  })

  it('drops what comes after its reader stopped', async () => {
    const queue = createQueue()
    queue.push('a')
    for await (const _ of queue.stream) break
    queue.push('b')

    expect(queue.closed).toBe(true)
  })

  it('rejects the reader with the error it fails with', async () => {
    const queue = createQueue()
    queue.push('a')
    queue.fail(new Error('The socket closed'))

    await expect(Array.fromAsync(queue.stream)).rejects.toThrow('The socket closed')
  })
})
