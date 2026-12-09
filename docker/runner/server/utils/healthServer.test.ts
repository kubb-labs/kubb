import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHealthServer } from './healthServer.ts'

let shutdown: AbortController

beforeEach(() => {
  shutdown = new AbortController()
})

afterEach(() => {
  shutdown.abort()
})

function listen(): Promise<number> {
  return createHealthServer({ version: '1.2.3', signal: shutdown.signal }).listen({ port: 0, host: '127.0.0.1' })
}

describe('createHealthServer', () => {
  it('reports the runner version on GET /api/health', async () => {
    const port = await listen()

    const response = await fetch(`http://127.0.0.1:${port}/api/health`)

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toStrictEqual({ status: 'ok', version: '1.2.3' })
  })

  it('answers 404 for another path or method', async () => {
    const port = await listen()

    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}/api/health`, { method: 'POST' })).status).toBe(404)
  })

  it('rejects when the port is taken', async () => {
    const port = await listen()

    await expect(createHealthServer({ version: '1.2.3', signal: shutdown.signal }).listen({ port, host: '127.0.0.1' })).rejects.toMatchObject({
      code: 'EADDRINUSE',
    })
  })

  it('closes when the signal aborts', async () => {
    const port = await listen()

    shutdown.abort()

    await expect(fetch(`http://127.0.0.1:${port}/api/health`)).rejects.toThrow()
  })
})
