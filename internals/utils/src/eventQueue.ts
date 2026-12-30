const MAX_QUEUED = 1_024
const RESERVED = 64

export type EventQueueOptions<TItem> = {
  /**
   * Whether the queue may drop `item` once only the reserved places are left.
   */
  isLossy: (item: TItem) => boolean
}

/**
 * A queue of at most 1,024 items between a sender that never waits and one reader. The last 64 places are kept
 * for items that `isLossy` refuses to drop. An item that finds the queue full fails the stream, never the sender.
 *
 * @example
 * ```ts
 * const queue = new EventQueue<string>({ isLossy: (line) => !line })
 * queue.push('first')
 * queue.close()
 * for await (const line of queue.stream) console.log(line)
 * ```
 */
export class EventQueue<TItem> {
  /**
   * The queued items, for one reader. It ends once `close` is called and the queue is read.
   */
  readonly stream: ReadableStream<TItem>
  readonly #isLossy: EventQueueOptions<TItem>['isLossy']
  #controller!: ReadableStreamDefaultController<TItem>
  #closed = false

  constructor({ isLossy }: EventQueueOptions<TItem>) {
    this.#isLossy = isLossy
    this.stream = new ReadableStream<TItem>(
      {
        start: (controller) => {
          this.#controller = controller
        },
        cancel: () => {
          this.#closed = true
        },
      },
      { highWaterMark: MAX_QUEUED },
    )
  }

  push(item: TItem): void {
    if (this.#closed) return
    const free = this.#controller.desiredSize ?? 0
    if (free <= RESERVED && this.#isLossy(item)) return
    if (free <= 0) {
      this.fail(new Error(`The event stream exceeded ${MAX_QUEUED} queued events`))
      return
    }
    this.#controller.enqueue(item)
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#controller.close()
  }

  /**
   * Drops the queued items and rejects the reader with `error`.
   */
  fail(error?: unknown): void {
    if (this.#closed) return
    this.#closed = true
    this.#controller.error(error)
  }
}
