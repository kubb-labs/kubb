import { createPublicFetch } from '@kubb/core'

let swap: { original: typeof fetch; users: number } | undefined

/**
 * Runs `run` with the global `fetch` limited to public addresses, then puts the original back.
 * Overlapping calls share one swap, and the last one to finish restores the original, so two
 * agents in one process cannot leave the public-only fetch installed.
 *
 * shortcut: the swap is process-wide, so other requests made during a run also go through it;
 * pass a `fetch` down to the adapter instead if a host runs unrelated requests next to a job.
 */
export async function withPublicFetch<T>(run: () => Promise<T>): Promise<T> {
  const current = (swap ??= { original: globalThis.fetch, users: 0 })
  if (current.users++ === 0) globalThis.fetch = createPublicFetch()
  try {
    return await run()
  } finally {
    if (--current.users === 0) {
      globalThis.fetch = current.original
      swap = undefined
    }
  }
}
