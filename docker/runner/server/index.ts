import runnerPackage from '../package.json' with { type: 'json' }
import { createRunner } from './runner.ts'
import { createHealthServer } from './health-server.ts'
import { createHeartbeat } from './heartbeat.ts'
import { logger } from './logger.ts'

try {
  process.loadEnvFile()
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
}

const shutdown = new AbortController()

function stop(): void {
  shutdown.abort()
}

process.once('SIGINT', stop)
process.once('SIGTERM', stop)

async function serveHealth(): Promise<void> {
  try {
    await createHealthServer({ version: runnerPackage.version, signal: shutdown.signal }).listen({
      port: Number(process.env.PORT ?? 3000),
      host: process.env.HOST ?? '0.0.0.0',
    })
  } catch (error) {
    logger.error('runner:boot', error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    stop()
  }
}

void serveHealth()
createHeartbeat({ url: process.env.KUBB_RUNNER_HEARTBEAT_URL, signal: shutdown.signal }).start()

try {
  await createRunner({ signal: shutdown.signal }).run()
} catch (error) {
  logger.error('runner:connect', 'Runner stopped', { message: error instanceof Error ? error.message : String(error) })
  process.exitCode = 1
} finally {
  stop()
}
