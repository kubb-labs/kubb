// Serves the Kubb runner to the page that booted this machine, one session per connection on the guest's loopback.
import { statSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { lineTransport, serveRunner } from '@kubb/studio'
import manifest from './package.json' with { type: 'json' }

const CONFIG = 'kubb.config.mjs'

// The guest's network carries plain HTTP alone, to kubb.dev and registry.npmjs.org, which the page answers with
// `fetch()`. So each is served on localhost, and a request there is handed to its host without the request's headers.
// registry.mjs sends the request of `kubb add` for the Kubb registry here. npm asks again for a package it has in
// its cache with `If-None-Match`, which the page would send on, and the npm registry refuses the CORS preflight that
// header needs. An answer without `ETag` also keeps npm from asking that way.
function forward({ port, host }) {
  createHttpServer(async (request, response) => {
    try {
      const target = new URL(request.url, `http://${host}`)
      if (target.host !== host) throw new Error(`Not ${host}`)
      const answer = await fetch(target)
      response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream' })
      if (!answer.body) {
        response.end()
        return
      }
      await pipeline(Readable.fromWeb(answer.body), response)
    } catch {
      // Once the answer has started, the status is out, so the connection ends early and the client sees a failure.
      if (response.headersSent) {
        response.destroy()
        return
      }
      response.writeHead(502).end()
    }
  }).listen(port, '127.0.0.1')
}

forward({ port: 7001, host: 'kubb.dev' })
forward({ port: 7002, host: 'registry.npmjs.org' })

createServer((socket) => {
  // A page that reloads drops its connection mid-message, which is no reason to stop serving the next one.
  socket.on('error', () => {})
  void serveRunner({
    transport: lineTransport({ input: socket, output: socket }),
    configPath: CONFIG,
    // Read again once `kubb add` has changed the file.
    loadConfigs: async () => {
      const { default: config } = await import(`./${CONFIG}?${statSync(CONFIG).mtimeMs}`)
      return [{ ...config, plugins: config.plugins ?? [] }]
    },
    // The project has no version of its own. build.sh pins kubb exactly, so this is the Kubb release on the disk.
    version: manifest.dependencies.kubb,
    // Takes the spec the page sends, the way a hosted runner does.
    runnerType: 'managed',
    permissions: { allowRead: true, allowReadInput: true, allowAdd: true },
  })
}).listen(7000, '127.0.0.1')
