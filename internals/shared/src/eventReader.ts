import { nextTurn } from '@internals/utils'

export type EventReaderOptions<TEvent> = {
  events: AsyncIterable<TEvent>
  /**
   * Handles one event. The reader hands over the next one once it settles.
   */
  handle: (event: TEvent) => void | Promise<void>
}

class EventReader<TEvent> {
  /**
   * Resolves once `events` ended and every event is handled. Rejects when the stream or `handle` failed.
   */
  readonly done: Promise<void>
  #turn: Promise<void> = Promise.resolve()

  constructor(options: EventReaderOptions<TEvent>) {
    this.done = this.#read(options)
    // The build goes on after a failure here, so whoever awaits `done` hears about it then.
    this.done.catch(() => {
      this.#turn = this.done
    })
  }

  async #read({ events, handle }: EventReaderOptions<TEvent>): Promise<void> {
    for await (const event of events) {
      this.#turn = Promise.resolve(handle(event))
      await this.#turn
    }
  }

  /**
   * Resolves once every event sent so far is handled. Rejects like `done` when the stream or `handle` failed.
   */
  async caughtUp(): Promise<void> {
    let handled: Promise<void>
    do {
      handled = this.#turn
      await handled
      // An event that waits in the stream starts its turn before the event loop moves on.
      await nextTurn()
    } while (handled !== this.#turn)
  }
}

export type { EventReader }

/**
 * Reads the events of a run while the run goes on. `caughtUp` lets the caller hold the next step back until the
 * terminal shows what already happened.
 *
 * @example
 * ```ts
 * const reader = createEventReader({ events: run.events, handle: (event) => summary.push(event) })
 * for await (const result of Kubb.generate(configs, { run })) await reader.caughtUp()
 * run.close()
 * await reader.done
 * ```
 */
export function createEventReader<TEvent>(options: EventReaderOptions<TEvent>): EventReader<TEvent> {
  return new EventReader(options)
}
