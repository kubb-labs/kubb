import { once } from 'node:events'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { AgentTransport } from './connect.ts'

/**
 * Carries one JSON message per line over a pair of byte streams, such as a process's stdin and stdout.
 * Nothing else may write to `output`, or the peer reads it as a message.
 *
 * @example
 * ```ts
 * const transport = lineTransport({ input: process.stdin, output: process.stdout })
 * ```
 */
export function lineTransport({ input, output }: { input: Readable; output: Writable }): AgentTransport {
  const received: Array<string> = []
  let waiting: PromiseWithResolvers<string> | undefined
  let ended: Error | undefined
  const lines = createInterface({ input, crlfDelay: Infinity })

  function end(reason: Error): void {
    ended ??= reason
    waiting?.reject(ended)
    waiting = undefined
  }

  lines.on('line', (line) => {
    if (!line) return
    if (!waiting) {
      received.push(line)
      return
    }
    waiting.resolve(line)
    waiting = undefined
  })
  lines.once('close', () => end(new Error('The peer closed the stream')))

  return {
    // Waits for a full pipe to drain, so a large result never piles up in memory.
    async send(message) {
      if (!output.write(`${message}\n`)) await once(output, 'drain')
    },
    receive() {
      const next = received.shift()
      if (next !== undefined) return Promise.resolve(next)
      if (ended) return Promise.reject(ended)
      waiting = Promise.withResolvers<string>()
      return waiting.promise
    },
    abort(reason) {
      end(reason instanceof Error ? reason : new Error(String(reason)))
      lines.close()
    },
  }
}
