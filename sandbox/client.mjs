import { createRequire } from 'node:module'
import { Readable, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

/**
 * Opens a session with the runner in `kernel`, the way the page does. The client packages come from `project`, the
 * project on the disk, so both ends run the same versions.
 */
export async function connectRunner(kernel, project) {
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

async function open(kernel) {
  for (;;) {
    try {
      return await kernel.connect(7000)
    } catch (error) {
      // Node is still starting.
      if (error.code !== 'ECONNREFUSED') throw error
      await delay(200)
    }
  }
}
