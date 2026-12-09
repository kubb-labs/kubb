import type { BootProgress, KernelHandle, NetSpec } from 'unkernel/web'
import { version } from '../package.json'
import { createExtensionStore, type SavedExtension } from './extensionStore.ts'
import { type Guest, markSaved, packChanges, unpackChanges } from './guestFiles.ts'
import { createLineSplitter, describeBootProgress, describeDownload, formatMegabytes } from './progress.ts'
import { fetchSnapshot } from './snapshotCache.ts'

/** The steps of a sandbox start, in order. */
export type SandboxStep = 'runtime' | 'support' | 'download' | 'disks' | 'resume' | 'connect'

/** What a start reports while it runs: the step it is on, the snapshot's download, and output lines. */
export type SandboxReporter = {
  step: (step: SandboxStep) => void
  download: (loaded: number, total: number) => void
  line: (text: string) => void
}

/** The connection to the Kubb runner in the sandbox, which `lineTransport` from `@kubb/studio` speaks. */
export type SandboxConnection = {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  /** Settles once the connection ended, however it ended. */
  closed: Promise<unknown>
}

export type SandboxOptions = {
  /** Where the sandbox builds are, one folder per Kubb version, such as `/sandbox` for `/sandbox/5.39.0/kubb.snap.gz`. */
  baseUrl: string
}

export type StartSandboxOptions = {
  report: SandboxReporter
  /** Stops the start. */
  signal?: AbortSignal
}

/** Where the runner in the snapshot listens, on the guest's loopback. `sandbox/project/runner.mjs` sets it. */
const RUNNER_PORT = 7000

/**
 * The guest's whole network: plain HTTP to these two hosts, which the tab answers with `fetch()`, so `kubb add` can
 * read the Kubb registry and npm can download a package. It names no Wisp server, so nothing else is reachable.
 */
const SANDBOX_NETWORK = {
  kind: 'net',
  backend: { kind: 'wisp', servers: [], routes: { 'registry.npmjs.org': 'https://registry.npmjs.org', 'kubb.dev': 'https://kubb.dev' } },
} satisfies NetSpec

function trackDownload(response: Response, report: SandboxReporter): ReadableStream<Uint8Array<ArrayBuffer>> {
  const total = Number(response.headers.get('content-length')) || 0
  let loaded = 0
  let quarter = -1
  report.download(0, total)
  const describe = (done: boolean) => {
    const step = describeDownload({ what: 'the snapshot', loaded, total, done }, quarter)
    if (!step) return
    quarter = step.quarter
    report.line(step.line)
  }

  return response.body!.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        loaded += chunk.byteLength
        report.download(loaded, total)
        describe(false)
        controller.enqueue(chunk)
      },
      flush: () => describe(true),
    }),
  )
}

function reportKernelProgress(report: SandboxReporter) {
  const downloads = new Map<string, number>()

  return (progress: BootProgress) => {
    if (progress.stage !== 'download') return report.line(describeBootProgress(progress))
    const step = describeDownload({ ...progress, what: `the ${progress.what}` }, downloads.get(progress.what) ?? -1)
    if (!step) return
    downloads.set(progress.what, step.quarter)
    report.line(step.line)
  }
}

/**
 * Kubb's browser sandbox: Linux, run by [Unkernel](https://github.com/pithings/unkernel) in this tab, resumed from the
 * snapshot of this Kubb version, in which the Kubb runner already runs. The page must be cross-origin isolated.
 * Make one with {@link createSandbox}.
 *
 * @example
 * ```ts
 * const sandbox = createSandbox({ baseUrl: '/sandbox' })
 * const connection = await sandbox.start({ report: { step: console.info, download: () => {}, line: console.info } })
 * sandbox.stop()
 * ```
 */
export class Sandbox {
  /** The Kubb version whose build this sandbox restores: the package's own. */
  readonly version: string = version
  readonly baseUrl: string
  #kernel: KernelHandle | undefined
  #store: ReturnType<typeof createExtensionStore> | undefined

  constructor({ baseUrl }: SandboxOptions) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  /** Made on first use, since it needs the page's `location`, which a server render has none of. */
  get #extensions(): ReturnType<typeof createExtensionStore> {
    this.#store ??= createExtensionStore(this.url('').replace(/\/$/, ''))
    return this.#store
  }

  /** The URL of a file in this version's build. */
  url(file: string): string {
    return new URL(`${this.baseUrl}/${this.version}/${file}`, location.href).href
  }

  /**
   * Resumes the machine and connects to the runner. A machine that still runs from an earlier start stops first.
   */
  async start({ report, signal }: StartSandboxOptions): Promise<SandboxConnection> {
    this.stop()
    const { version } = this
    report.step('runtime')
    // Loaded here, so only someone who opens the sandbox downloads the kernel.
    const { ANSI, checkSupport, createKernel, decodeSnapshot, openDistroDisk, openHttpDisk } = await import('unkernel/web')
    signal?.throwIfAborted()
    report.step('support')
    const support = await checkSupport()
    if (!support.ok) throw new Error(`This browser cannot run the sandbox: ${support.problems.join('; ')}`)
    report.line('This browser runs WebAssembly with BigInt and JSPI')

    const [distro, disk] = [this.url('alpine.erofs'), this.url('kubb.erofs')]
    report.step('download')
    const { response: snapshot, kept } = await fetchSnapshot(this.url('kubb.snap.gz'), signal)
    if (!snapshot.ok || !snapshot.body) throw new Error(`Could not download the sandbox for Kubb ${version} (HTTP ${snapshot.status})`)
    report.line(
      kept
        ? `Reading the snapshot for Kubb ${version} kept on this device`
        : `Downloading the snapshot for Kubb ${version}, kept on this device for the next start`,
    )
    const snapshotBytes = trackDownload(snapshot, report).pipeThrough(new DecompressionStream('gzip'))
    const unpacked = new Uint8Array(await new Response(snapshotBytes).arrayBuffer())
    report.line(`Unpacked the snapshot (${formatMegabytes(unpacked.byteLength)})`)
    const restore = decodeSnapshot(unpacked)
    signal?.throwIfAborted()
    report.step('disks')
    // The snapshot names its disks by the files the build read. The tab reads the same images over HTTP, so their names
    // as it sees them take the place of the recorded ones.
    const distroDisk = await openDistroDisk(distro, { prefetch: false })
    report.line('Opened the Alpine disk')
    const kubbDisk = await openHttpDisk(disk, { persist: false })
    report.line('Opened the Kubb disk')
    restore.disks = [distroDisk.snapshotState(), kubbDisk.snapshotState()]
    signal?.throwIfAborted()

    report.step('resume')
    const kernel = await createKernel({
      // Off the page's thread, so a generation never freezes the page.
      worker: true,
      distro,
      disks: [{ kind: 'http', url: disk, readOnly: true }],
      restore,
      // The build takes its snapshot with a network card, and a restore needs the same devices.
      net: SANDBOX_NETWORK,
      onProgress: reportKernelProgress(report),
      onOutput: createLineSplitter(report.line, ANSI),
      log: report.line,
      signal,
    })
    this.#kernel = kernel
    try {
      await this.#restoreExtensions(kernel, report)
      report.step('connect')
      report.line(`Opening a connection to the runner on port ${RUNNER_PORT}`)
      const { readable, writable, closed } = await kernel.connect(RUNNER_PORT)
      report.line('Connected, waiting for the runner to answer')

      return { readable, writable, closed }
    } catch (error) {
      this.stop()
      throw error
    }
  }

  /**
   * Keeps the extension the last `kubb add` installed on this device, by its package name and version, so the next
   * start restores it in about a second instead of installing it again. Call it after an add succeeded. Resolves with
   * the extension, or undefined when no extension changed or no machine runs.
   */
  async saveExtension(): Promise<SavedExtension | undefined> {
    if (!this.#kernel) return undefined
    const changes = await packChanges(this.#kernel)
    if (!changes) return undefined
    await this.#extensions.save(changes.extension, changes.archive)

    return changes.extension
  }

  /** Forgets the extensions kept on this device for this Kubb version. A running machine keeps them until it stops. */
  clearExtensions(): Promise<void> {
    return this.#extensions.clear()
  }

  async #restoreExtensions(guest: Guest, report: SandboxReporter): Promise<void> {
    const saved = await this.#extensions.list().catch(() => [])
    try {
      for (const { name, version, archive } of saved) {
        await unpackChanges(guest, archive)
        report.line(`Restored ${name} ${version}, added on an earlier visit`)
      }
    } catch (error) {
      // What the archives hold is never needed: the visitor can add the extension again.
      report.line(`${error instanceof Error ? error.message : String(error)}. Forgot the kept extensions.`)
      await this.#extensions.clear().catch(() => undefined)
    }
    await markSaved(guest)
  }

  /** Stops the machine, which ends the connection. Does nothing when no machine runs. */
  stop(): void {
    this.#kernel?.stop()
    this.#kernel = undefined
  }
}

export function createSandbox(options: SandboxOptions): Sandbox {
  return new Sandbox(options)
}
