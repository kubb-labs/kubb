import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { styleText } from 'node:util'
import { isAgent } from './env.ts'
import { isOutdated } from './registry.ts'
import { getLatestVersion } from './updateCheck.ts'

/** How long a command waits for the update check after it ends. The stored answer comes back at once. */
const NOTICE_WAIT_MS = 1_000

/** A started update check. `print` writes the notice to stderr when npm has a newer version. */
export type UpdateNotice = { print: () => Promise<void> }

/** The line printed when a newer Kubb is on npm. */
function updateNotice({ current, latest }: { current: string; latest: string }): string {
  return `${styleText('yellow', 'Update available:')} v${current} → ${styleText('green', `v${latest}`)}. Update the ${styleText('cyan', 'kubb')} package, then run ${styleText('cyan', 'kubb update')}.`
}

/**
 * Starts the update check for a command other than `kubb generate`, which prints its own notice. Call `print` after the
 * command: it waits at most one second, then writes the notice to stderr. Nothing prints in CI, for an AI coding agent,
 * or when stderr is not a terminal.
 */
export function startUpdateNotice({ current }: { current: string }): UpdateNotice {
  if (!process.stderr.isTTY || isAgent()) return { print: async () => {} }

  const controller = new AbortController()
  const latest = getLatestVersion(controller.signal)

  return {
    async print() {
      const timer = new AbortController()
      const found = await Promise.race([latest, delay(NOTICE_WAIT_MS, undefined, { signal: timer.signal }).catch(() => undefined)])
      timer.abort()
      // Aborting settles a request still in flight, so the process can exit.
      controller.abort()
      if (found && isOutdated({ installed: current, latest: found })) console.error(`\n${updateNotice({ current, latest: found })}`)
    },
  }
}
