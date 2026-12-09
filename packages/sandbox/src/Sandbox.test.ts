import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import { createExtensionsStore } from './ExtensionsStore.ts'
import type { SandboxReporter } from './Sandbox.ts'
import { createSandbox } from './Sandbox.ts'

type ExecOptions = { input?: string | Uint8Array; encoding?: string }

/** The build folder of this version, where the store keeps its extensions. */
const FOLDER = `https://studio.test/sandbox/${version}`

const PLUGIN_TS = { name: '@kubb/plugin-ts', version: '6.0.4' }

/**
 * The guest every machine shares: it answers `find` with `changed`, `cat` with the JSON in `files`, and `tar` with
 * `archive`, and writes what it ran to `events`. An unpack fails while `unpackError` is set.
 */
const guest = vi.hoisted(() => ({
  events: [] as Array<string>,
  changed: [] as Array<string>,
  files: {} as Record<string, unknown>,
  archive: new Uint8Array() as Uint8Array,
  unpackError: '',
  onUnpack: () => {},
}))

const unkernel = vi.hoisted(() => ({
  checkSupport: vi.fn(),
  connect: vi.fn(),
  createKernel: vi.fn(),
  stop: vi.fn(),
}))

vi.mock('unkernel/web', () => ({
  ANSI: new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
  checkSupport: unkernel.checkSupport,
  createKernel: unkernel.createKernel,
  decodeSnapshot: () => ({ disks: [] }),
  openDistroDisk: async () => ({ snapshotState: () => 'alpine' }),
  openHttpDisk: async () => ({ snapshotState: () => 'kubb' }),
}))

async function exec(file: string, args: ReadonlyArray<string>, { input }: ExecOptions = {}) {
  const command = file === 'sh' ? args[1]! : `${file} ${args.join(' ')}`

  if (command.startsWith('touch')) guest.events.push('mark')
  if (command.startsWith('find')) return { stdout: guest.changed.join('\n'), stderr: '', exitCode: 0 }
  if (file === 'cat') {
    const path = args[0]!

    return path in guest.files ? { stdout: JSON.stringify(guest.files[path]), stderr: '', exitCode: 0 } : { stdout: '', stderr: '', exitCode: 1 }
  }
  if (command.startsWith('tar czf')) {
    guest.events.push('pack')

    return { stdout: guest.archive, stderr: new Uint8Array(), exitCode: 0 }
  }
  if (command.startsWith('tar xzmf')) {
    guest.events.push(`unpack ${(input as Uint8Array)[0]}`)
    guest.onUnpack()
    if (guest.unpackError) return { stdout: '', stderr: guest.unpackError, exitCode: 2 }
  }

  return { stdout: '', stderr: '', exitCode: 0 }
}

function createMachine() {
  return { connect: unkernel.connect, exec, stop: unkernel.stop }
}

/** Cache Storage as the browser keeps it, one cache of responses by URL for each name. */
function fakeCaches(): Map<string, Map<string, Response>> {
  const caches = new Map<string, Map<string, Response>>()

  function open(name: string) {
    const entries = caches.get(name) ?? new Map<string, Response>()
    caches.set(name, entries)

    return {
      match: async (url: string) => entries.get(url)?.clone(),
      put: async (url: string, response: Response) => void entries.set(url, new Response(await response.arrayBuffer(), response)),
      keys: async () => [...entries.keys()].map((url) => new Request(url)),
      delete: async (request: Request) => entries.delete(request.url),
    }
  }
  vi.stubGlobal('caches', { open: async (name: string) => open(name) })

  return caches
}

function createReporter(): SandboxReporter & { steps: Array<string>; lines: Array<string> } {
  const steps: Array<string> = []
  const lines: Array<string> = []

  return { steps, lines, step: (step) => steps.push(step), download: () => {}, line: (text) => lines.push(text) }
}

/** Makes the guest report an add of `@kubb/plugin-ts`, whose files pack to `archive`. */
function addPluginTs(archive: Uint8Array): void {
  guest.changed = ['project/package.json', 'project/node_modules/@kubb/plugin-ts/kubb-extension.json']
  guest.files = {
    'project/package.json': { devDependencies: { '@kubb/plugin-ts': '6.0.4' } },
    'project/node_modules/@kubb/plugin-ts/package.json': PLUGIN_TS,
  }
  guest.archive = archive
}

async function keepExtensions(): Promise<void> {
  const store = createExtensionsStore(FOLDER)
  await store.save({ extension: PLUGIN_TS, archive: new Uint8Array([1]) })
  await store.save({ extension: { name: '@kubb/plugin-zod', version: '6.1.0' }, archive: new Uint8Array([2]) })
}

describe('Sandbox', () => {
  beforeEach(() => {
    Object.assign(guest, { events: [], changed: [], files: {}, archive: new Uint8Array(), unpackError: '', onUnpack: () => {} })
    vi.stubGlobal('location', { href: 'https://studio.test/runners/sandbox/editor' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(gzipSync('snapshot'))),
    )
    fakeCaches()
    unkernel.checkSupport.mockResolvedValue({ ok: true, problems: [] })
    unkernel.connect.mockImplementation(async () => {
      guest.events.push('connect')

      return { readable: new ReadableStream(), writable: new WritableStream(), closed: Promise.resolve() }
    })
    unkernel.createKernel.mockImplementation(async () => createMachine())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('reads the build of its own version under the base URL', () => {
    const sandbox = createSandbox({ baseUrl: '/sandbox/' })

    expect(sandbox.url('kubb.snap.gz')).toBe(`${FOLDER}/kubb.snap.gz`)
  })

  it('reports each step and connects to the runner', async () => {
    const report = createReporter()
    const sandbox = createSandbox({ baseUrl: '/sandbox' })

    const connection = await sandbox.start({ report })

    expect(report.steps).toStrictEqual(['runtime', 'support', 'download', 'disks', 'resume', 'connect'])
    expect(unkernel.connect).toHaveBeenCalledWith(7000)
    expect(connection.readable).toBeInstanceOf(ReadableStream)
  })

  it('stops the machine from an earlier start before it starts again', async () => {
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    await sandbox.start({ report: createReporter() })

    await sandbox.start({ report: createReporter() })

    expect(unkernel.stop).toHaveBeenCalledOnce()
  })

  it('stops the machine when the runner does not answer', async () => {
    unkernel.connect.mockRejectedValue(new Error('ECONNREFUSED'))
    const sandbox = createSandbox({ baseUrl: '/sandbox' })

    await expect(sandbox.start({ report: createReporter() })).rejects.toThrow('ECONNREFUSED')

    expect(unkernel.stop).toHaveBeenCalledOnce()
  })

  it('names the missing features when the browser cannot run it', async () => {
    unkernel.checkSupport.mockResolvedValue({ ok: false, problems: ['no JSPI'] })
    const sandbox = createSandbox({ baseUrl: '/sandbox' })

    await expect(sandbox.start({ report: createReporter() })).rejects.toThrow('This browser cannot run the sandbox: no JSPI')
  })

  it('restores the kept extensions in order before it connects', async () => {
    await keepExtensions()
    const report = createReporter()

    await createSandbox({ baseUrl: '/sandbox' }).start({ report })

    expect(guest.events).toStrictEqual(['unpack 1', 'unpack 2', 'mark', 'connect'])
    expect(report.lines).toContain('Restored @kubb/plugin-ts 6.0.4, added on an earlier visit')
  })

  it('forgets the kept extensions when one does not unpack, and connects to a fresh machine without them', async () => {
    await keepExtensions()
    guest.unpackError = 'invalid magic'
    const report = createReporter()

    await createSandbox({ baseUrl: '/sandbox' }).start({ report })

    expect(await createExtensionsStore(FOLDER).list()).toStrictEqual([])
    expect(report.lines).toContain('The sandbox could not unpack an extension: invalid magic. Forgot the kept extensions.')
    expect(unkernel.createKernel).toHaveBeenCalledTimes(2)
    expect(unkernel.stop).toHaveBeenCalledOnce()
    expect(guest.events).toStrictEqual(['unpack 1', 'mark', 'connect'])
  })

  it('stops the machine of a start that was stopped while it resumed', async () => {
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    let resumed: (() => void) | undefined
    unkernel.createKernel.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (resumed = resolve))

      return createMachine()
    })
    const starting = sandbox.start({ report: createReporter() })
    await vi.waitFor(() => expect(resumed).toBeDefined())

    sandbox.stop()
    resumed!()

    await expect(starting).rejects.toThrow('The sandbox was stopped while it started')
    expect(unkernel.stop).toHaveBeenCalledOnce()
    expect(unkernel.connect).not.toHaveBeenCalled()
  })

  it('stops instead of connecting when the start is canceled while extensions restore', async () => {
    await keepExtensions()
    const cancel = new AbortController()
    guest.onUnpack = () => cancel.abort()

    await expect(createSandbox({ baseUrl: '/sandbox' }).start({ report: createReporter(), signal: cancel.signal })).rejects.toThrow()

    expect(unkernel.connect).not.toHaveBeenCalled()
    expect(unkernel.stop).toHaveBeenCalledOnce()
  })

  it('says only stable releases have a build when a prerelease finds none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    )
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    Object.defineProperty(sandbox, 'version', { value: '5.39.0-beta.1' })

    await expect(sandbox.start({ report: createReporter() })).rejects.toThrow(
      'Could not download the sandbox for Kubb 5.39.0-beta.1 (HTTP 404). Only stable Kubb releases publish a sandbox build',
    )
  })

  it('keeps the extension an add installed, by package name and version', async () => {
    addPluginTs(new Uint8Array([7]))
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    await sandbox.start({ report: createReporter() })

    const saved = await sandbox.saveExtension()

    expect(saved).toStrictEqual(PLUGIN_TS)
    expect(await createExtensionsStore(FOLDER).list()).toStrictEqual([{ ...PLUGIN_TS, archive: new Uint8Array([7]) }])
  })

  it('saves one extension at a time, so two saves never write the index at once', async () => {
    addPluginTs(new Uint8Array([7]))
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    await sandbox.start({ report: createReporter() })
    guest.events = []

    await Promise.all([sandbox.saveExtension(), sandbox.saveExtension()])

    expect(guest.events).toStrictEqual(['pack', 'mark', 'pack', 'mark'])
    expect(await createExtensionsStore(FOLDER).list()).toHaveLength(2)
  })

  it('forgets the kept extensions on request', async () => {
    await keepExtensions()

    await createSandbox({ baseUrl: '/sandbox' }).clearExtensions()

    expect(await createExtensionsStore(FOLDER).list()).toStrictEqual([])
  })

  it('keeps nothing when no machine runs', async () => {
    addPluginTs(new Uint8Array([7]))

    const saved = await createSandbox({ baseUrl: '/sandbox' }).saveExtension()

    expect(saved).toBeUndefined()
    expect(guest.events).toStrictEqual([])
  })
})
