import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import type { SandboxReporter } from './Sandbox.ts'
import { createSandbox } from './Sandbox.ts'

const unkernel = vi.hoisted(() => ({
  checkSupport: vi.fn(),
  connect: vi.fn(),
  createKernel: vi.fn(),
  exec: vi.fn(),
  stop: vi.fn(),
}))

const store = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), clear: vi.fn() }))
const guestFiles = vi.hoisted(() => ({ markSaved: vi.fn(), packChanges: vi.fn(), unpackChanges: vi.fn() }))

vi.mock('unkernel/web', () => ({
  ANSI: new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'),
  checkSupport: unkernel.checkSupport,
  createKernel: unkernel.createKernel,
  decodeSnapshot: () => ({ disks: [] }),
  openDistroDisk: async () => ({ snapshotState: () => 'alpine' }),
  openHttpDisk: async () => ({ snapshotState: () => 'kubb' }),
}))

const snapshot = vi.hoisted(() => ({ fetchSnapshot: vi.fn() }))
vi.mock('./snapshotCache.ts', () => snapshot)

vi.mock('./extensionStore.ts', () => ({ createExtensionStore: vi.fn(() => store) }))
vi.mock('./guestFiles.ts', () => guestFiles)

function createReporter(): SandboxReporter & { steps: Array<string>; lines: Array<string> } {
  const steps: Array<string> = []
  const lines: Array<string> = []
  return { steps, lines, step: (step) => steps.push(step), download: () => {}, line: (text) => lines.push(text) }
}

describe('Sandbox', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { href: 'https://studio.test/runners/sandbox/editor' })
    unkernel.checkSupport.mockResolvedValue({ ok: true, problems: [] })
    unkernel.connect.mockResolvedValue({ readable: new ReadableStream(), writable: new WritableStream(), closed: Promise.resolve() })
    unkernel.createKernel.mockImplementation(async () => ({ connect: unkernel.connect, exec: unkernel.exec, stop: unkernel.stop }))
    snapshot.fetchSnapshot.mockImplementation(async () => ({ response: new Response(gzipSync('snapshot')), kept: false }))
    store.list.mockResolvedValue([])
    store.clear.mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('reads the build of its own version under the base URL', () => {
    const sandbox = createSandbox({ baseUrl: '/sandbox/' })

    expect(sandbox.url('kubb.snap.gz')).toBe(`https://studio.test/sandbox/${version}/kubb.snap.gz`)
  })

  it('reports each step and connects to the runner', async () => {
    const report = createReporter()
    const sandbox = createSandbox({ baseUrl: '/sandbox' })

    const connection = await sandbox.start({ report })

    expect(report.steps).toEqual(['runtime', 'support', 'download', 'disks', 'resume', 'connect'])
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
    const order: Array<string> = []
    store.list.mockResolvedValue([
      { name: '@kubb/plugin-ts', version: '6.0.4', archive: new Uint8Array([1]) },
      { name: '@kubb/plugin-zod', version: '6.1.0', archive: new Uint8Array([2]) },
    ])
    guestFiles.unpackChanges.mockImplementation(async (_guest, archive: Uint8Array) => void order.push(`unpack ${archive[0]}`))
    guestFiles.markSaved.mockImplementation(async () => void order.push('mark'))
    unkernel.connect.mockImplementation(async () => {
      order.push('connect')
      return { readable: new ReadableStream(), writable: new WritableStream(), closed: Promise.resolve() }
    })
    const report = createReporter()

    await createSandbox({ baseUrl: '/sandbox' }).start({ report })

    expect(order).toEqual(['unpack 1', 'unpack 2', 'mark', 'connect'])
    expect(report.lines).toContain('Restored @kubb/plugin-ts 6.0.4, added on an earlier visit')
  })

  it('forgets the kept extensions when one does not unpack, and connects to a fresh machine without them', async () => {
    store.list.mockResolvedValue([{ name: '@kubb/plugin-ts', version: '6.0.4', archive: new Uint8Array([1]) }])
    guestFiles.unpackChanges.mockRejectedValue(new Error('The sandbox could not unpack an extension: invalid magic'))
    const report = createReporter()

    await createSandbox({ baseUrl: '/sandbox' }).start({ report })

    expect(store.clear).toHaveBeenCalledOnce()
    expect(report.lines).toContain('The sandbox could not unpack an extension: invalid magic. Forgot the kept extensions.')
    expect(unkernel.createKernel).toHaveBeenCalledTimes(2)
    expect(unkernel.stop).toHaveBeenCalledOnce()
    expect(unkernel.connect).toHaveBeenCalledOnce()
  })

  it('stops the machine of a start that was stopped while it resumed', async () => {
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    let resumed!: () => void
    unkernel.createKernel.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (resumed = resolve))
      return { connect: unkernel.connect, exec: unkernel.exec, stop: unkernel.stop }
    })
    const starting = sandbox.start({ report: createReporter() })
    await vi.waitFor(() => expect(resumed).toBeDefined())

    sandbox.stop()
    resumed()

    await expect(starting).rejects.toThrow('The sandbox was stopped while it started')
    expect(unkernel.stop).toHaveBeenCalledOnce()
    expect(unkernel.connect).not.toHaveBeenCalled()
  })

  it('stops instead of connecting when the start is canceled while extensions restore', async () => {
    const cancel = new AbortController()
    store.list.mockResolvedValue([{ name: '@kubb/plugin-ts', version: '6.0.4', archive: new Uint8Array([1]) }])
    guestFiles.unpackChanges.mockImplementation(async () => cancel.abort())

    await expect(createSandbox({ baseUrl: '/sandbox' }).start({ report: createReporter(), signal: cancel.signal })).rejects.toThrow()
    expect(unkernel.connect).not.toHaveBeenCalled()
    expect(unkernel.stop).toHaveBeenCalledOnce()
  })

  it('says only stable releases have a build when a prerelease finds none', async () => {
    snapshot.fetchSnapshot.mockResolvedValue({ response: new Response(null, { status: 404 }), kept: false })
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    Object.defineProperty(sandbox, 'version', { value: '5.39.0-beta.1' })

    await expect(sandbox.start({ report: createReporter() })).rejects.toThrow(
      'Could not download the sandbox for Kubb 5.39.0-beta.1 (HTTP 404). Only stable Kubb releases publish a sandbox build',
    )
  })

  it('keeps the extension an add installed, by package name and version', async () => {
    const extension = { name: '@kubb/plugin-ts', version: '6.0.4' }
    guestFiles.packChanges.mockResolvedValue({ extension, archive: new Uint8Array([1]) })
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    await sandbox.start({ report: createReporter() })

    expect(await sandbox.saveExtension()).toEqual(extension)
    expect(store.save).toHaveBeenCalledWith(extension, new Uint8Array([1]))
  })

  it('saves one extension at a time, so two saves never write the index at once', async () => {
    const order: Array<string> = []
    guestFiles.packChanges.mockImplementation(async () => {
      order.push('pack')
      return { extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: new Uint8Array([1]) }
    })
    store.save.mockImplementation(async () => void order.push('save'))
    const sandbox = createSandbox({ baseUrl: '/sandbox' })
    await sandbox.start({ report: createReporter() })

    await Promise.all([sandbox.saveExtension(), sandbox.saveExtension()])

    expect(order).toEqual(['pack', 'save', 'pack', 'save'])
  })

  it('forgets the kept extensions on request', async () => {
    await createSandbox({ baseUrl: '/sandbox' }).clearExtensions()

    expect(store.clear).toHaveBeenCalledOnce()
  })

  it('keeps nothing when no machine runs', async () => {
    expect(await createSandbox({ baseUrl: '/sandbox' }).saveExtension()).toBeUndefined()
    expect(guestFiles.packChanges).not.toHaveBeenCalled()
  })
})
