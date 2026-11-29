import type { WriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { connect as connectSocket, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { controlPort, createWorkerLog, getWorkerStatus, startWorkerServer, stopWorker } from './background.ts'
import type { WorkerServerResult } from './background.ts'
import { getProjectKubbHome } from './credentials.ts'

const streams = vi.hoisted(() => [] as Array<WriteStream>)
const statFailure = vi.hoisted(() => ({ error: undefined as Error | undefined }))

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    statSync: ((...args: Parameters<typeof fs.statSync>) => {
      if (statFailure.error) throw statFailure.error
      return fs.statSync(...args)
    }) as typeof fs.statSync,
    createWriteStream: (...args: Parameters<typeof fs.createWriteStream>) => {
      const stream = fs.createWriteStream(...args)
      streams.push(stream)
      return stream
    },
  }
})

let home: string
const owners: Array<WorkerServerResult> = []

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-worker-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  for (const owner of owners.splice(0)) if (!('existing' in owner)) await owner.close()
  vi.unstubAllEnvs()
  statFailure.error = undefined
  await rm(home, { recursive: true, force: true })
})

it('allows one simultaneous owner and stops only through authenticated control', async () => {
  const signals = [new AbortController(), new AbortController()]
  owners.push(...(await Promise.all(signals.map((signal) => startWorkerServer({ shutdown: signal })))))
  expect(owners.filter((owner) => !('existing' in owner))).toHaveLength(1)
  const ownerIndex = owners.findIndex((owner) => !('existing' in owner))
  const owner = owners[ownerIndex]!
  if ('existing' in owner) throw new Error('Missing owner')
  await owner.state('connected')
  expect(await getWorkerStatus()).toMatchObject({ running: true, state: 'connected', pid: process.pid })
  const file = path.join(getProjectKubbHome(), 'worker.json')
  const record = JSON.parse(await readFile(file, 'utf8')) as { port: number }
  expect((await stat(file)).mode & 0o777).toBe(0o600)

  // An unrelated local client must not be able to stop this project.
  await new Promise<void>((resolve, reject) => {
    const socket = connectSocket({ host: '127.0.0.1', port: record.port })
    socket.on('error', reject)
    socket.once('connect', () => socket.write(JSON.stringify({ id: 'wrong', command: 'stop' }) + '\n'))
    socket.once('close', () => resolve())
  })
  expect(signals[ownerIndex]!.signal.aborted).toBe(false)
  signals[ownerIndex]!.signal.addEventListener(
    'abort',
    () => {
      void owner.close()
      owners.splice(0)
    },
    { once: true },
  )
  expect(await stopWorker()).toBe(true)
  expect(signals[ownerIndex]!.signal.aborted).toBe(true)
  expect(await getWorkerStatus()).toEqual({ running: false, state: 'stopped' })
})

it('reclaims stale state without signaling its PID and retains login-required status', async () => {
  const first = await startWorkerServer({ shutdown: new AbortController() })
  if ('existing' in first) throw new Error('Unexpected owner')
  await first.close()
  const file = path.join(getProjectKubbHome(), 'worker.json')
  const record = JSON.parse(await readFile(file, 'utf8')) as { port: number }
  // PID reuse is harmless: ownership comes from the listener and nonce.
  await writeFile(file, JSON.stringify({ ...record, pid: process.pid, state: 'connected' }))
  await expect(stopWorker()).resolves.toBe(false)
  const listener = createServer((socket) => socket.once('data', () => socket.end('{}')))
  await new Promise<void>((resolve) => listener.listen(record.port, '127.0.0.1', resolve))
  try {
    await expect(stopWorker()).rejects.toThrow('Cannot verify')
  } finally {
    await new Promise<void>((resolve) => listener.close(() => resolve()))
  }
  const next = await startWorkerServer({ shutdown: new AbortController() })
  if ('existing' in next) throw new Error('Unexpected owner')
  await next.state('authentication required')
  await next.close()
  expect(await getWorkerStatus()).toEqual({ running: false, state: 'authentication required' })
  await expect(stopWorker()).resolves.toBe(false)
})

it('reports that no worker was running when there is no record', async () => {
  await expect(stopWorker()).resolves.toBe(false)
})

it('keeps saving worker state after one write fails', async () => {
  const owner = await startWorkerServer({ shutdown: new AbortController() })
  if ('existing' in owner) throw new Error('Unexpected owner')
  owners.push(owner)
  const file = path.join(getProjectKubbHome(), 'worker.json')
  // A non-empty folder at the record path makes the rename fail once.
  await rm(file, { force: true })
  await mkdir(path.join(file, 'blocker'), { recursive: true })
  await expect(owner.state('connected')).rejects.toThrow()
  await rm(file, { recursive: true, force: true })
  await owner.state('reconnecting')
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ state: 'reconnecting' })
})

it('uses KUBB_STUDIO_CONTROL_PORT for the control port and rejects invalid values', () => {
  vi.stubEnv('KUBB_STUDIO_CONTROL_PORT', '45123')
  expect(controlPort()).toBe(45123)
  vi.stubEnv('KUBB_STUDIO_CONTROL_PORT', '80')
  expect(() => controlPort()).toThrow('KUBB_STUDIO_CONTROL_PORT')
  vi.stubEnv('KUBB_STUDIO_CONTROL_PORT', 'abc')
  expect(() => controlPort()).toThrow('KUBB_STUDIO_CONTROL_PORT')
})

it('appends to the worker log and moves a full log to worker.log.1 instead of emptying it', async () => {
  const logPath = path.join(home, 'worker.log')
  await writeFile(logPath, 'earlier\n')
  const log = createWorkerLog({ path: logPath, maxBytes: 20 })

  log.write('first line\n')
  log.write('second\n')
  await log.flush()

  expect(await readFile(`${logPath}.1`, 'utf8')).toBe('earlier\nfirst line\n')
  expect(await readFile(logPath, 'utf8')).toBe('second\n')
  if (process.platform !== 'win32') expect((await stat(logPath)).mode & 0o777).toBe(0o600)
})

it('keeps only the end of a line longer than the whole log', async () => {
  const logPath = path.join(home, 'worker.log')
  const log = createWorkerLog({ path: logPath, maxBytes: 4 })

  log.write('abcdef')
  await log.flush()

  expect(await readFile(logPath, 'utf8')).toBe('cdef')
})

it('starts the worker log when the log cannot be checked', async () => {
  const logPath = path.join(home, 'worker.log')
  statFailure.error = Object.assign(new Error('EACCES'), { code: 'EACCES' })
  const log = createWorkerLog({ path: logPath })
  statFailure.error = undefined
  log.write('line\n')
  await log.flush()

  expect(await readFile(logPath, 'utf8')).toBe('line\n')
})

it('opens the worker log again after its stream fails', async () => {
  const logPath = path.join(home, 'worker.log')
  const log = createWorkerLog({ path: logPath })
  log.write('before\n')
  await log.flush()

  const failed = streams.at(-1)!
  await new Promise<void>((resolve) => failed.once('close', () => resolve()).destroy(new Error('ENOSPC')))
  log.write('after\n')
  await log.flush()

  expect(await readFile(logPath, 'utf8')).toBe('before\nafter\n')
})
