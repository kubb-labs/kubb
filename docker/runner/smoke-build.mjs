import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { createBuild } from '@kubb/build'
import { lineTransport, serveRunner } from '@kubb/studio'
import { RunnerMessage } from '@kubb/studio/protocol'
import { RpcSession } from 'capnweb'
import config from './kubb.config.ts'

// Exercise the RPC target from the published runtime inside the image. An old runtime
// can generate and report healthy while Cap'n Web rejects build as a missing method.
assert.equal(typeof createBuild, 'function')

const toRunner = new PassThrough()
const toPeer = new PassThrough()
const shutdown = new AbortController()
const done = serveRunner({
  transport: lineTransport({ input: toRunner, output: toPeer }),
  configPath: 'kubb.config.ts',
  root: process.cwd(),
  version: 'smoke',
  loadConfigs: async () => [config],
  runnerType: 'managed',
  permissions: { allowWrite: false },
  signal: shutdown.signal,
})
const runner = new RpcSession(lineTransport({ input: toPeer, output: toRunner })).getRemoteMain()

try {
  await runner.connect({ runner: { slug: 'smoke' }, organization: { slug: 'smoke' }, studioVersion: 'smoke' })
  // A real build RPC must reach the permission check, without exchanging a token
  // or contacting a registry. A missing method or different error fails the smoke.
  assert.equal(typeof RunnerMessage.BUILD_NOT_ALLOWED, 'string')
  await assert.rejects(async () => runner.build({ run: { id: 'smoke' }, idToken: 'smoke' }).result(), {
    message: RunnerMessage.BUILD_NOT_ALLOWED,
  })
} finally {
  shutdown.abort()
  await done
}
