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

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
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
    await expect(stopWorker()).rejects.toMatchObject({ diagnostic: { code: 'KUBB_STUDIO_WORKER_FAILED' } })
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

it('keeps saving worker state after one write fails', async () => {
  const owner = await startWorkerServer({ shutdown: new AbortController() })
  if ('existing' in owner) throw new Error('Unexpected owner')
  owners.push(owner)
  const file = path.join(getProjectKubbHome(), 'worker.json')
  // A non-empty folder at the record path makes the rename fail once.
  await rm(file, { force: true })
  await mkdir(path.join(file, 'blocker'), { recursive: true })
  await expect(owner.state('connected')).rejects.toThrow('rename')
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

it('appends to the worker log and moves a full log to worker.log.1', async () => {
  const logPath = path.join(home, 'worker.log')
  await writeFile(logPath, 'earlier\n')
  const log = createWorkerLog({ path: logPath, maxBytes: 20 })

  log.write('first line\n')
  log.write('second\n')
  await log.flush()

  expect(await readFile(`${logPath}.1`, 'utf8')).toBe('earlier\nfirst line\n')
  expect(await readFile(logPath, 'utf8')).toBe('second\n')
})

it.skipIf(process.platform === 'win32')('lets only its owner read the worker log', async () => {
  const logPath = path.join(home, 'worker.log')
  const log = createWorkerLog({ path: logPath, maxBytes: 20 })

  log.write('first line\n')
  log.write('second line\n')
  await log.flush()

  expect((await stat(logPath)).mode & 0o777).toBe(0o600)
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

const validRecord = { id: 'a'.repeat(32), pid: 4242, port: 9, state: 'authentication required', startedAt: 1 }

async function storeRecord(record: unknown): Promise<void> {
  await mkdir(home, { recursive: true })
  await writeFile(path.join(home, 'worker.json'), JSON.stringify(record))
}

it('accepts a stored worker record with the right shape', async () => {
  // No worker listens on the stored port, so a record that is accepted reports its stored state.
  await storeRecord(validRecord)

  expect(await getWorkerStatus(home)).toEqual({ running: false, state: 'authentication required' })
})

it.each([
  ['null', null],
  ['an array', [validRecord]],
  ['a short id', { ...validRecord, id: 'short' }],
  ['pid 1', { ...validRecord, pid: 1 }],
  ['a string pid', { ...validRecord, pid: '4242' }],
  ['a port out of range', { ...validRecord, port: 70_000 }],
  ['a fractional port', { ...validRecord, port: 1.5 }],
  ['an unknown state', { ...validRecord, state: 'unknown' }],
  ['a string startedAt', { ...validRecord, startedAt: 'now' }],
])('refuses a stored worker record with %s', async (_name, record) => {
  await storeRecord(record)

  expect(await getWorkerStatus(home)).toEqual({ running: false, state: 'stopped' })
})
