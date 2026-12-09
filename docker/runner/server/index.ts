import runnerPackage from '../package.json' with { type: 'json' }
import { createRunner } from './studio.ts'
import { createHealthServer } from './utils/healthServer.ts'
import { createHeartbeat } from './utils/heartbeat.ts'
import { logger } from './utils/logger.ts'

try {
  process.loadEnvFile()
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const shutdown = new AbortController()

function stop(): void {
  shutdown.abort()
}

process.once('SIGINT', stop)
process.once('SIGTERM', stop)

createHealthServer({ version: runnerPackage.version, signal: shutdown.signal })
  .listen({ port: Number(process.env.PORT ?? 3000), host: process.env.HOST ?? '0.0.0.0' })
  .catch((error: Error) => {
    logger.error('runner:boot', error.message)
    process.exitCode = 1
    stop()
  })
createHeartbeat({ url: process.env.KUBB_RUNNER_HEARTBEAT_URL, signal: shutdown.signal }).start()

try {
  await createRunner({ signal: shutdown.signal }).run()
} catch (error) {
  logger.error('runner:connect', 'Runner stopped', { message: error instanceof Error ? error.message : String(error) })
  process.exitCode = 1
} finally {
  stop()
}
