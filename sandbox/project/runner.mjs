// Serves the Kubb runner to the page that booted this machine, one session per connection on the guest's loopback.
import { statSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { lineTransport, serveRunner } from '@kubb/studio'
import manifest from './package.json' with { type: 'json' }

const CONFIG = 'kubb.config.mjs'

// `kubb add` reads the registry over HTTPS, or over HTTP on localhost only, and the guest's network carries plain
// HTTP alone. So this hands a request on localhost to kubb.dev, which the page answers.
createHttpServer(async (request, response) => {
  try {
    const target = new URL(request.url, 'http://kubb.dev')
    if (target.host !== 'kubb.dev') throw new Error('Not the Kubb registry')
    const answer = await fetch(target)
    response.writeHead(answer.status).end(Buffer.from(await answer.arrayBuffer()))
  } catch {
    response.writeHead(502).end()
  }
}).listen(7001, '127.0.0.1')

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
