import { toError } from './errors.ts'

/** A value that may already be resolved or still pending.
 *
 * @example
 * ```ts
 * function load(id: string): PossiblePromise<string> {
 *   return cache.get(id) ?? fetchRemote(id)
 * }
 * ```
 */
export type PossiblePromise<T> = Promise<T> | T

export type InParallelOptions<TItem> = {
  /** Items to work through, handed out in order. */
  items: ReadonlyArray<TItem>
  /** How many items may be in flight at once. */
  limit: number
  /** Runs once per item, with the item's position so a caller can report progress. */
  run: (item: TItem, index: number) => Promise<void>
}

/**
 * Runs `run` over every item with at most `limit` in flight. Workers share one iterator, so each
 * takes the next item the moment it frees up instead of waiting for a batch to drain. The first
 * rejection rejects the call, and the other workers start no new item after it.
 *
 * @throws {RangeError} When `limit` is not a positive whole number, which would run no item at all.
 *
 * @example
 * ```ts
 * await inParallel({
 *   items: files,
 *   limit: 50,
 *   run: async (file) => {
 *     await write(file.path, file.source)
 *   },
 * })
 * ```
 */
export async function inParallel<TItem>({ items, limit, run }: InParallelOptions<TItem>): Promise<void> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError(`inParallel needs a limit of 1 or more, got ${limit}`)
  const queue = items.entries()
  let failed = false

  const worker = async (): Promise<void> => {
    for (const [index, item] of queue) {
      if (failed) return
      await run(item, index).catch((error: unknown) => {
        failed = true
        throw error
      })
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
}

/**
 * Resolves after `ms`, or rejects with the reason of `signal` once it aborts.
 *
 * @example
 * `await wait({ ms: 2_000, signal })`
 */
export function wait({ ms, signal }: { ms: number; signal?: AbortSignal | undefined }): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(toError(signal?.reason))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/**
 * Lets the event loop take a turn, so sockets, timers, and other readers run before a long task goes on.
 *
 * @example
 * `await nextTurn()`
 */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

/**
 * Waits for a promise and drops its rejection. Never rejects.
 *
 * Use it with `void` on a promise that is awaited later or not at all, so a rejection is not reported as unhandled.
 *
 * @example
 * ```ts
 * const registry = fetchPlugins()
 * void settled(registry)
 * ```
 */
export async function settled(promise: PromiseLike<unknown>): Promise<undefined> {
  try {
    await promise
  } catch {
    // Dropped on purpose.
  }
  return undefined
}
