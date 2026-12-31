import { once } from 'node:events'
import { createServer, type Server } from 'node:http'

export type HealthServerOptions = {
  version: string
  signal: AbortSignal
}

/**
 * Answers `GET /api/health` for the image's health check, and 404 for everything else.
 */
class HealthServer {
  readonly #server: Server

  constructor({ version, signal }: HealthServerOptions) {
    this.#server = createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/api/health') {
        response.writeHead(404).end()
        return
      }

      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', version }))
    })
    signal.addEventListener('abort', () => this.#server.close(), { once: true })
  }

  /**
   * Starts listening and returns the bound port. Rejects when the port cannot be bound.
   */
  async listen({ port, host }: { port: number; host: string }): Promise<number> {
    this.#server.listen(port, host)
    await once(this.#server, 'listening')

    const address = this.#server.address()
    if (address === null || typeof address === 'string') throw new Error('The health server has no port to report')

    return address.port
  }
}

export type { HealthServer }

export function createHealthServer(options: HealthServerOptions): HealthServer {
  return new HealthServer(options)
}
