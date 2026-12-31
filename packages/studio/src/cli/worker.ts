import { format } from 'node:util'
import { createWorkerLog, getWorkerLogPath, startWorkerServer, type WorkerLaunch } from './background.ts'
import { type Credentials, redactSecrets } from './credentials.ts'
import { connect } from './run-studio.ts'

process.title = 'Kubb'

// Under 1 MiB, with the previous MiB kept in `worker.log.1`.
const logFile = createWorkerLog({ path: getWorkerLogPath() })
let credentials: Partial<Credentials> = {}
function log(...args: Array<unknown>) {
  // Read on every line: a refresh or a new pairing replaces the token and key.
  const line = redactSecrets(`${new Date().toISOString()} ${format(...args)}\n`, [process.env.KUBB_TOKEN, credentials.token, credentials.privateKey])
  logFile.write(line)
}
console.log = log
console.info = log
console.warn = log
console.error = log
const shutdown = new AbortController()
const events = process as unknown as NodeJS.EventEmitter
const stop = () => shutdown.abort()
events.once('SIGINT', stop)
events.once('SIGTERM', stop)

const launch = await new Promise<WorkerLaunch>((resolve) => process.once('message', (message) => resolve(message as WorkerLaunch)))
credentials = launch.prepared.credentials
const control = await startWorkerServer({ shutdown }).catch(async (error: unknown) => {
  log(error)
  await logFile.flush()
  // oxlint-disable-next-line unicorn/no-process-exit -- The IPC channel to the parent keeps a worker without a server alive.
  process.exit(1)
})
process.send?.({ started: true })
process.disconnect?.()
if (!('existing' in control)) {
  try {
    log('Background connection starting')
    await connect(launch.options, {
      prepared: launch.prepared,
      signal: shutdown.signal,
      onCredentials: (next) => {
        credentials = next
      },
      onState: async (state) => {
        log(state)
        // The connection goes on when its state cannot be saved.
        await control.state(state).catch(log)
      },
    }).catch((error: unknown) => {
      log(error instanceof Error ? error.message : 'Connection failed')
      process.exitCode = 1
    })
  } finally {
    await control.close()
  }
}
