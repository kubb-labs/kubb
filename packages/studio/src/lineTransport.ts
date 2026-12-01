import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { finished, type Readable, type Writable } from 'node:stream'
import type { RpcTransport } from 'capnweb'

/**
 * Carries one JSON message per line over a pair of byte streams, such as a process's stdin and stdout.
 * Nothing else may write to `output`, or the peer reads it as a message. The session's end ends `output`.
 */
export function lineTransport({ input, output }: { input: Readable; output: Writable }): RpcTransport {
  const reader = createInterface({ input, crlfDelay: Infinity })
  const lines = reader[Symbol.asyncIterator]()
  const ended = new AbortController()
  function abort() {
    ended.abort()
    reader.close()
    output.end()
  }
  // Also hears an error of the output, which would otherwise end the process.
  finished(output, { readable: false }, abort)

  return {
    async send(message) {
      if (!output.write(`${message}\n`)) await once(output, 'drain', { signal: ended.signal })
    },
    async receive() {
      for (;;) {
        const { done, value } = await lines.next()
        if (done) throw new Error('The peer closed the stream')
        if (value) return value
      }
    },
    abort,
  }
}
