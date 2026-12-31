import { hash, randomBytes } from 'node:crypto'
import { createWriteStream, openSync, renameSync, statSync, type WriteStream } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { connect as connectSocket, createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { settled } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import { x } from 'tinyexec'
import '../runner/studio-diagnostics.ts'
import { getProjectKubbHome } from './credentials.ts'
import type { PreparedConnection, StudioOptions, WorkerState } from './run-studio.ts'

export type WorkerRecord = {
  id: string
  pid: number
  port: number
  state: WorkerState
  /**
   * When the worker started, in epoch milliseconds. Absent in a record from an older Kubb.
   */
  startedAt?: number
}
const states = new Set<WorkerState>(['starting', 'connected', 'reconnecting', 'authentication required', 'stopped'])
export const getWorkerLogPath = (): string => path.join(getProjectKubbHome(), 'worker.log')
const statePath = (home = getProjectKubbHome()) => path.join(home, 'worker.json')

// The worker log, written through one stream so logging never blocks the worker. A full log moves to `<path>.1`.
class WorkerLog {
  readonly #path: string
  readonly #maxBytes: number
  #size: number
  #stream: WriteStream | undefined
  // Writes not on disk yet, across a rotation too, so `flush` waits for all of them.
  #pending = 0
  readonly #waiting: Array<() => void> = []

  constructor({ path: logPath, maxBytes = 1024 * 1024 }: { path: string; maxBytes?: number }) {
    this.#path = logPath
    this.#maxBytes = maxBytes
    this.#size = WorkerLog.#sizeOf(logPath)
    this.#stream = this.#open()
  }

  // A log that cannot be read, such as one behind a denied folder, must not stop the worker from starting.
  static #sizeOf(logPath: string): number {
    try {
      return statSync(logPath, { throwIfNoEntry: false })?.size ?? 0
    } catch {
      return 0
    }
  }

  // Opened here, not by the stream, so the stream holds this file even after a rotation renames it.
  #open(flags: 'a' | 'w' = 'a'): WriteStream | undefined {
    try {
      const stream = createWriteStream(this.#path, { fd: openSync(this.#path, flags, 0o600) })
      // A failed stream, such as one on a full disk, is dropped so the next line opens the log again.
      return stream.on('error', () => {
        if (this.#stream === stream) this.#stream = undefined
      })
    } catch {
      return undefined
    }
  }

  #rotate(): boolean {
    try {
      // The old stream keeps its file handle, so lines still in flight land in `<path>.1`.
      renameSync(this.#path, `${this.#path}.1`)
      return true
    } catch {
      // Logging must not stop generation, so a log that cannot move is emptied instead.
      return false
    }
  }

  readonly #settle = (): void => {
    this.#pending--
    if (this.#pending === 0) for (const resolve of this.#waiting.splice(0)) resolve()
  }

  write(line: string): void {
    // A log that could not open, such as a missing `KUBB_HOME`, is tried again on the next line.
    this.#stream ??= this.#open()
    const bytes = Buffer.from(line).subarray(-this.#maxBytes)
    if (this.#size > 0 && this.#size + bytes.length > this.#maxBytes) {
      const rotated = this.#rotate()
      this.#stream?.end()
      this.#stream = this.#open(rotated ? 'a' : 'w')
      this.#size = 0
    }
    if (!this.#stream) return
    this.#size += bytes.length
    this.#pending++
    this.#stream.write(bytes, this.#settle)
  }

  flush(): Promise<void> {
    return new Promise((resolve) => (this.#pending === 0 ? resolve() : this.#waiting.push(resolve)))
  }
}

/**
 * Creates the background worker log at `path`. Call `flush()` before `process.exit` so the last lines are on disk.
 */
export function createWorkerLog(options: { path: string; maxBytes?: number }): WorkerLog {
  return new WorkerLog(options)
}

const isWholeNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)

const startedAtOf = (value: unknown): { startedAt?: number } => (typeof value === 'number' && Number.isFinite(value) ? { startedAt: value } : {})

async function readWorker(home?: string): Promise<WorkerRecord | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(statePath(home), 'utf8'))
    if (!value || typeof value !== 'object') return undefined
    const { id, pid, port, state, startedAt } = value as Record<string, unknown>
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) return undefined
    if (!isWholeNumber(pid) || pid <= 1 || !isWholeNumber(port) || port <= 0 || port > 65535) return undefined
    if (!states.has(state as WorkerState)) return undefined

    return { id, pid, port, state: state as WorkerState, ...startedAtOf(startedAt) }
  } catch {
    return undefined
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Authenticated loopback IPC; a stored PID never authorizes sending a process signal. */
function requestWorker(record: WorkerRecord, command: 'status' | 'stop'): Promise<WorkerRecord> {
  return new Promise((resolve, reject) => {
    const socket = connectSocket({ host: '127.0.0.1', port: record.port })
    let received = ''
    socket.setTimeout(2_000, () => socket.destroy(new Error('Worker control timed out')))
    socket.once('error', reject)
    socket.once('connect', () => socket.write(JSON.stringify({ id: record.id, command }) + '\n'))
    socket.on('data', (chunk: Buffer) => {
      received += chunk.toString()
      if (received.length > 4096) socket.destroy(new Error('Invalid worker response'))
    })
    socket.once('end', () => {
      try {
        const response = JSON.parse(received) as WorkerRecord
        if (response.id !== record.id || response.pid !== record.pid || !states.has(response.state)) {
          throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: 'Worker identity changed' })
        }
        resolve(response)
      } catch (error) {
        reject(error)
      }
    })
  })
}

export type WorkerStatus = { running: boolean; state: WorkerState; pid?: number; startedAt?: number }

/**
 * Asks the worker of the project whose Kubb home is `home`, the current project by default, for its state.
 */
export async function getWorkerStatus(home?: string): Promise<WorkerStatus> {
  const record = await readWorker(home)
  if (!record) return { running: false, state: 'stopped' }
  try {
    const response = await requestWorker(record, 'status')
    const { startedAt } = response
    return { running: true, state: response.state, pid: response.pid, ...(typeof startedAt === 'number' && Number.isFinite(startedAt) && { startedAt }) }
  } catch {
    return { running: false, state: record.state === 'authentication required' ? record.state : 'stopped' }
  }
}

/**
 * Stops this project's background worker through its authenticated control port. Resolves `true`
 * when a running worker was stopped, `false` when none was running.
 */
export async function stopWorker(): Promise<boolean> {
  const record = await readWorker()
  if (!record) return false
  try {
    await requestWorker(record, 'stop')
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== 'ECONNREFUSED' &&
      isAlive(record.pid) &&
      record.state !== 'stopped' &&
      record.state !== 'authentication required'
    ) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.studioWorkerFailed,
        severity: 'error',
        message: 'Cannot verify the background worker. No process was signaled.',
        help: 'Check `worker.log`, then stop the process by hand if it is still running.',
      })
    }
    return false
  }
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    try {
      await requestWorker(record, 'status')
    } catch {
      return true
    }
    await delay(100)
  }
  throw new Diagnostics.Error({
    code: Diagnostics.code.studioWorkerFailed,
    severity: 'error',
    message: 'The worker has not finished shutting down. Check worker.log and try again.',
  })
}

/**
 * The worker's loopback control port. `KUBB_STUDIO_CONTROL_PORT` overrides it when the port
 * derived from the project directory is taken by another program.
 */
export function controlPort(): number {
  const override = process.env['KUBB_STUDIO_CONTROL_PORT']?.trim()
  // Hash the project directory so each project gets its own port.
  if (!override) return 20_000 + (Number.parseInt(hash('sha256', getProjectKubbHome()).slice(0, 8), 16) % 30_000)
  const port = Number(override)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `KUBB_STUDIO_CONTROL_PORT must be a whole number from 1024 to 65535, got "${override}".`,
    })
  }
  return port
}

export type WorkerServerOptions = { shutdown: AbortController }

class WorkerServer {
  readonly #record: WorkerRecord = { id: randomBytes(16).toString('hex'), pid: process.pid, port: 0, state: 'starting', startedAt: Date.now() }
  readonly #shutdown: AbortController
  readonly #server: Server
  #saving = Promise.resolve()

  constructor({ shutdown }: WorkerServerOptions) {
    this.#shutdown = shutdown
    this.#server = createServer((socket) => this.#accept(socket))
  }

  async listen(port: number): Promise<boolean> {
    try {
      await new Promise<void>((resolve, reject) => {
        this.#server.once('error', reject)
        this.#server.listen(port, '127.0.0.1', resolve)
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      return false
    }
    this.#record.port = port
    try {
      await this.#save()
    } catch (error) {
      this.#server.close()
      throw error
    }
    return true
  }

  async state(state: WorkerState): Promise<void> {
    this.#record.state = state
    await this.#save()
  }

  async close(): Promise<void> {
    try {
      if (this.#record.state !== 'authentication required') {
        this.#record.state = 'stopped'
        await this.#save()
      }
    } finally {
      await new Promise<void>((resolve, reject) => this.#server.close((error) => (error ? reject(error) : resolve())))
    }
  }

  #save(): Promise<void> {
    const record = this.#record
    const value = JSON.stringify(record)
    // Recover from an earlier failed write so one error does not freeze the record on disk.
    // The caller still gets its own write's result.
    const write = this.#writeAfter({ previous: this.#saving, id: record.id, value })
    this.#saving = write
    return write
  }

  async #writeAfter({ previous, id, value }: { previous: Promise<void>; id: string; value: string }): Promise<void> {
    await settled(previous)
    await this.#write({ id, value })
  }

  async #write({ id, value }: { id: string; value: string }): Promise<void> {
    const temporary = `${statePath()}.${id}`
    await writeFile(temporary, value, { mode: 0o600 })
    await rename(temporary, statePath())
  }

  #accept(socket: Socket): void {
    const record = this.#record
    let input = ''
    socket.setTimeout(2_000, () => socket.destroy())
    socket.on('error', () => {})
    socket.on('data', (chunk: Buffer) => {
      input += chunk.toString()
      if (input.length > 4096) {
        socket.destroy()
        return
      }
      if (!input.includes('\n')) return
      try {
        const request = JSON.parse(input) as { id?: unknown; command?: unknown }
        if (request.id !== record.id || !['status', 'stop'].includes(String(request.command))) {
          socket.destroy()
          return
        }
        socket.end(JSON.stringify(record))
        if (request.command === 'stop') this.#shutdown.abort()
      } catch {
        socket.destroy()
      }
    })
  }
}

export type WorkerServerResult = WorkerServer | { existing: WorkerRecord }

/** The listening port is the project lock, so stale state never needs a PID-based takeover. */
export async function startWorkerServer(options: WorkerServerOptions): Promise<WorkerServerResult> {
  const worker = new WorkerServer(options)
  const port = controlPort()
  if (await worker.listen(port)) return worker
  // Let a simultaneous starter finish writing its record before checking ownership.
  await delay(100)
  const existing = await readWorker()
  if (existing?.port === port) {
    try {
      return { existing: await requestWorker(existing, 'status') }
    } catch {
      /* Refuse an unverified listener. */
    }
  }
  throw new Diagnostics.Error({
    code: Diagnostics.code.studioWorkerFailed,
    severity: 'error',
    message: `The project control port ${port} is occupied or another worker is starting.`,
    help: 'Stop the program on that port, or set `KUBB_STUDIO_CONTROL_PORT` to a free port.',
  })
}

export type WorkerLaunch = { options: StudioOptions; prepared: PreparedConnection }

// The caller passes `prepare`, so this file does not import `run-studio.ts`, which loads it lazily.
/**
 * Spawns the detached background worker, hands it the prepared connection over IPC, and waits for
 * its `{ started: true }` answer. A worker that exits, answers anything else, or misses the timeout
 * is killed, and the call rejects.
 */
export async function startWorker(options: StudioOptions, prepare: () => Promise<PreparedConnection>): Promise<void> {
  const current = await getWorkerStatus()
  if (current.running) {
    console.log(`Already running (${current.state}, PID ${current.pid}).`)
    return
  }
  const prepared = await prepare()
  const entry = path.join(path.dirname(createRequire(import.meta.url).resolve('@kubb/studio/package.json')), 'dist', 'worker.js')
  const child = x(process.execPath, [...process.execArgv, entry], {
    nodeOptions: { cwd: process.cwd(), detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] },
  }).process
  if (!child) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioWorkerFailed,
      severity: 'error',
      message: 'Background worker failed to start',
      help: 'Run `kubb studio run` to see why it fails.',
    })
  }
  try {
    const started = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('Background worker startup timed out')), 20_000)
      const done = (error?: Error) => {
        clearTimeout(timer)
        child.removeListener('error', failed)
        child.removeListener('exit', exited)
        child.removeListener('message', ready)
        if (error) reject(error)
        else resolve()
      }
      const failed = (error: Error) => done(error)
      const exited = () => done(new Error(`Background worker exited during startup. Check ${getWorkerLogPath()}`))
      child.once('error', failed)
      child.once('exit', exited)
      const ready = (message: unknown) => {
        if (!message || typeof message !== 'object' || !('started' in message) || message.started !== true) {
          done(new Error('Invalid worker startup response'))
          return
        }
        done()
      }
      child.once('message', ready)
      child.send({ options: { ...options, autoOpen: false }, prepared } satisfies WorkerLaunch, (error) => {
        if (error) done(error)
      })
    })
    await started
    if (child.connected) child.disconnect()
    child.unref()
    const status = await getWorkerStatus()
    // An MCP client reads the runner ID from here and passes it to `kubb_generate`.
    console.log(`Background worker ${status.state} (PID ${status.pid ?? child.pid}). Runner ID ${prepared.credentials.runnerId}. Logs: ${getWorkerLogPath()}`)
  } catch (error) {
    // This is the child we just spawned, not a PID recovered from disk.
    child.kill('SIGTERM')
    throw error
  }
}
