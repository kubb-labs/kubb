import { createServer } from 'node:http'
import runnerPackage from '../package.json' with { type: 'json' }
import { createRunner } from './studio.ts'
import { logger } from './utils/logger.ts'

try {
  process.loadEnvFile()
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const shutdown = new AbortController()
const version = runnerPackage.version
const server = createServer((request, response) => {
  if (request.method !== 'GET' || request.url !== '/api/health') {
    response.writeHead(404).end()
    return
  }
  response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', version }))
})
server.on('error', (error) => {
  logger.error('runner:boot', error.message)
  process.exitCode = 1
  shutdown.abort()
})
server.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '0.0.0.0')

function stop() {
  shutdown.abort()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)

const monitor = process.env.KUBB_RUNNER_HEARTBEAT_URL
const timer = monitor
  ? setInterval(() => {
      void fetch(monitor, { signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(10_000)]) })
        .then((response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
        })
        .catch((error: unknown) => {
          if (!shutdown.signal.aborted)
            logger.warn('runner:heartbeat', 'Monitoring ping failed', { message: error instanceof Error ? error.name : 'Unknown error' })
        })
    }, 5 * 60_000)
  : undefined
shutdown.signal.addEventListener(
  'abort',
  () => {
    clearInterval(timer)
    server.close()
  },
  { once: true },
)

try {
  await createRunner({ signal: shutdown.signal }).run()
} catch (error) {
  logger.error('runner:connect', 'Runner stopped', { message: error instanceof Error ? error.message : String(error) })
  process.exitCode = 1
} finally {
  stop()
}
