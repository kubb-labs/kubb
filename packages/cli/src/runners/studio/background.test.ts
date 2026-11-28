import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { connect as connectSocket, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { controlPort, getWorkerStatus, startWorker, startWorkerServer, stopWorker } from './background.ts'
import type { WorkerServerResult } from './background.ts'
import { getProjectKubbHome } from './credentials.ts'
import type { PreparedConnection, StudioOptions } from './run.ts'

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

describe('startWorker', () => {
  const launch = { studioUrl: 'https://kubb.studio', permission: {} } as unknown as StudioOptions
  const prepared = { configPath: 'kubb.config.ts', credentials: { token: 'secret-token' }, permissions: {} } as unknown as PreparedConnection

  // A fake worker entry: it records its PID and what it received, then behaves as `body` says.
  async function fakeEntry(body: string): Promise<{ entry: string; pid: () => Promise<number>; received: () => Promise<unknown> }> {
    const entry = path.join(home, `worker-${Math.random().toString(16).slice(2)}.mjs`)
    const pidFile = `${entry}.pid`
    const receivedFile = `${entry}.json`
    await writeFile(
      entry,
      `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
process.once('message', (message) => {
  writeFileSync(${JSON.stringify(receivedFile)}, JSON.stringify(message))
  ${body}
})
setInterval(() => {}, 1000)
`,
    )
    return {
      entry,
      pid: async () => Number(await readFile(pidFile, 'utf8')),
      received: async () => JSON.parse(await readFile(receivedFile, 'utf8')),
    }
  }

  const isAlive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  it('hands the prepared connection to the worker and returns once it answers the handshake', async () => {
    const fake = await fakeEntry(`process.send({ started: true }); process.once('disconnect', () => process.exit(0))`)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await startWorker(launch, async () => prepared, { entry: fake.entry })

    // Opening the browser is the foreground's job, so the worker never does it.
    expect(await fake.received()).toEqual({ options: { ...launch, autoOpen: false }, prepared })
    await vi.waitFor(async () => expect(isAlive(await fake.pid())).toBe(false))
  })

  it('kills a worker that answers the handshake wrongly', async () => {
    const fake = await fakeEntry(`process.send({ started: 'maybe' })`)

    await expect(startWorker(launch, async () => prepared, { entry: fake.entry })).rejects.toThrow('Invalid worker startup response')
    await vi.waitFor(async () => expect(isAlive(await fake.pid())).toBe(false))
  })

  it('kills a worker that misses the startup timeout', async () => {
    const fake = await fakeEntry('')

    await expect(startWorker(launch, async () => prepared, { entry: fake.entry, timeoutMs: 500 })).rejects.toThrow('Background worker startup timed out')
    await vi.waitFor(async () => expect(isAlive(await fake.pid())).toBe(false))
  })

  it('names the log when the worker exits during startup', async () => {
    const fake = await fakeEntry('process.exit(1)')

    await expect(startWorker(launch, async () => prepared, { entry: fake.entry })).rejects.toThrow('Background worker exited during startup')
  })
})
