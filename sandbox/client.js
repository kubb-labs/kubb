import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

/**
 * Opens a session with the runner in `kernel`, the way the page does. The client packages come from `project`, the
 * project on the disk, so both ends run the same versions.
 */
export async function openRunnerSession(kernel, project) {
  const disk = createRequire(`${project}/package.json`)
  const { RpcSession } = await import(pathToFileURL(disk.resolve('capnweb')).href)
  const { lineTransport } = await import(pathToFileURL(disk.resolve('@kubb/studio')).href)

  const socket = await open(kernel)
  const output = Writable.fromWeb(socket.writable)
  // The session writes its goodbye after the socket closed, which is fine.
  output.on('error', () => {})
  const runner = new RpcSession(lineTransport({ input: Readable.fromWeb(socket.readable), output })).getRemoteMain()

  return { runner, close: () => socket.close() }
}

/** How long the runner may take to listen after the machine starts. */
const STARTUP_MS = 120_000

async function open(kernel) {
  const deadline = Date.now() + STARTUP_MS
  for (;;) {
    try {
      return await kernel.connect(7000)
    } catch (error) {
      if (error.code !== 'ECONNREFUSED') throw error
      // A runner that exited never listens, so stop waiting and show why.
      if (Date.now() > deadline) {
        const log = await kernel.exec('cat', ['/tmp/runner.log'], { user: 'root' }).then(
          ({ stdout }) => stdout,
          () => '',
        )
        throw new Error(`The runner did not listen on port 7000 within ${STARTUP_MS / 1000} s. Its log:\n${log}`, { cause: error })
      }
      // Node is still starting.
      await delay(200)
    }
  }
}
