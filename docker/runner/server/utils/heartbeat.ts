import { logger } from './logger.ts'

const HEARTBEAT_EVERY_MS = 5 * 60_000
const HEARTBEAT_TIMEOUT_MS = 10_000

export type HeartbeatOptions = {
  /**
   * The monitoring URL to ping, from `KUBB_RUNNER_HEARTBEAT_URL`. Nothing is pinged when unset.
   */
  url: string | undefined
  /**
   * Aborting the signal stops the pings.
   */
  signal: AbortSignal
}

/**
 * Pings an uptime monitor every five minutes, so the monitor notices when the runner is gone.
 */
class Heartbeat {
  #url: string | undefined
  #signal: AbortSignal

  constructor({ url, signal }: HeartbeatOptions) {
    this.#url = url
    this.#signal = signal
  }

  start(): void {
    const url = this.#url
    if (!url) return

    const timer = setInterval(() => void this.#ping(url), HEARTBEAT_EVERY_MS)
    this.#signal.addEventListener('abort', () => clearInterval(timer), { once: true })
  }

  async #ping(url: string): Promise<void> {
    try {
      const response = await fetch(url, { signal: AbortSignal.any([this.#signal, AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS)]) })

      if (!response.ok) logger.warn('runner:heartbeat', 'Monitoring ping failed', { message: `HTTP ${response.status}` })
    } catch (error) {
      if (this.#signal.aborted) return

      // The name only: a fetch error message can carry the monitoring URL, which holds a secret.
      logger.warn('runner:heartbeat', 'Monitoring ping failed', { message: error instanceof Error ? error.name : 'Unknown error' })
    }
  }
}

export type { Heartbeat }

export function createHeartbeat(options: HeartbeatOptions): Heartbeat {
  return new Heartbeat(options)
}
