import type { BootProgress, CowDisk, CreateKernelOptions, DistroDisk, KernelHandle, NetSpec } from 'unkernel/web'
import { version as packageVersion } from '../package.json'
import { createExtensionsStore, type ExtensionsStore, type KeptExtension, type SavedExtension } from './extensions-store.ts'
import { type Guest, markSaved, packChanges, unpackChanges } from './guest-files.ts'
import { createLineSplitter, describeBootProgress, describeDownload, formatMegabytes } from './progress.ts'
import { fetchSnapshot } from './snapshot-cache.ts'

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
  signal?: AbortSignal | undefined
}

type Unkernel = typeof import('unkernel/web')

/** What a resume needs: the unpacked snapshot, the disks it reads, and the options for each machine. */
type ResumeOptions = {
  unkernel: Pick<Unkernel, 'createKernel' | 'decodeSnapshot'>
  snapshot: Uint8Array
  disks: Array<Pick<CowDisk | DistroDisk, 'snapshotState'>>
  options: CreateKernelOptions & { worker: true }
  attempt: number
}

/** Where the runner in the snapshot listens, on the guest's loopback. `sandbox/project/runner.js` sets it. */
const RUNNER_PORT = 7000

/**
 * The guest's whole network: plain HTTP to these two hosts, which the tab answers with `fetch()`, so `kubb add` can
 * read the Kubb registry and npm can download a package. It names no Wisp server, so nothing else is reachable.
 */
const SANDBOX_NETWORK = {
  kind: 'net',
  backend: { kind: 'wisp', servers: [], routes: { 'registry.npmjs.org': 'https://registry.npmjs.org', 'kubb.dev': 'https://kubb.dev' } },
} satisfies NetSpec

/** Counts the bytes of the snapshot as they pass, for the page's progress, and writes a line at each quarter. */
function trackDownload({ response, report }: { response: Response; report: SandboxReporter }): ReadableStream<Uint8Array<ArrayBuffer>> {
  const total = Number(response.headers.get('content-length')) || 0
  let loaded = 0
  let quarter = -1
  report.download(0, total)

  function describe(done: boolean): void {
    const step = describeDownload({ what: 'the snapshot', loaded, total, done, lastQuarter: quarter })
    if (!step) return

    quarter = step.quarter
    report.line(step.line)
  }

  if (!response.body) throw new Error('The snapshot download has no body')

  return response.body.pipeThrough(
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

/** Unkernel's download, compile and boot progress as output lines, a download a few lines at most. */
function reportKernelProgress(report: SandboxReporter): (progress: BootProgress) => void {
  const downloads = new Map<string, number>()

  return (progress: BootProgress) => {
    if (progress.stage !== 'download') {
      report.line(describeBootProgress(progress))
      return
    }

    const step = describeDownload({ ...progress, what: `the ${progress.what}`, lastQuarter: downloads.get(progress.what) ?? -1 })
    if (!step) return

    downloads.set(progress.what, step.quarter)
    report.line(step.line)
  }
}

/** Waits for `pending` and drops its error, so the next save in the queue runs either way. */
async function settle(pending: Promise<unknown>): Promise<void> {
  try {
    await pending
  } catch {
    // The caller of the failed save gets the error.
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
  readonly version: string = packageVersion
  readonly baseUrl: string
  #kernel: KernelHandle | undefined
  /** Counts the starts and stops, so a start that a newer start or a stop replaced stops the machine it made. */
  #attempt = 0
  /** Saves run one after another, since each reads and writes the store's index. */
  #saving: Promise<unknown> = Promise.resolve()
  #store: ExtensionsStore | undefined

  constructor({ baseUrl }: SandboxOptions) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
  }

  /** Made on first use, since it needs the page's `location`, which a server render has none of. */
  get #extensions(): ExtensionsStore {
    this.#store ??= createExtensionsStore(this.url('').replace(/\/$/, ''))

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
    const attempt = this.#attempt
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
    const { response: snapshot, kept } = await fetchSnapshot({ url: this.url('kubb.snap.gz'), signal })
    if (!snapshot.ok || !snapshot.body) {
      // Only a stable release uploads a build, so a prerelease of this package has none to download.
      const stable = /^\d+\.\d+\.\d+$/.test(version) ? '' : '. Only stable Kubb releases publish a sandbox build'
      throw new Error(`Could not download the sandbox for Kubb ${version} (HTTP ${snapshot.status})${stable}`)
    }
    report.line(
      kept
        ? `Reading the snapshot for Kubb ${version} kept on this device`
        : `Downloading the snapshot for Kubb ${version}, kept on this device for the next start`,
    )
    const snapshotBytes = trackDownload({ response: snapshot, report }).pipeThrough(new DecompressionStream('gzip'))
    const unpacked = new Uint8Array(await new Response(snapshotBytes).arrayBuffer())
    report.line(`Unpacked the snapshot (${formatMegabytes(unpacked.byteLength)})`)
    signal?.throwIfAborted()

    report.step('disks')
    // The snapshot names its disks by the files the build read. The tab reads the same images over HTTP, so their names
    // as it sees them take the place of the recorded ones.
    const distroDisk = await openDistroDisk(distro, { prefetch: false })
    report.line('Opened the Alpine disk')
    const kubbDisk = await openHttpDisk(disk, { persist: false })
    report.line('Opened the Kubb disk')
    signal?.throwIfAborted()

    const options: CreateKernelOptions & { worker: true } = {
      // Off the page's thread, so a generation never freezes the page.
      worker: true,
      distro,
      disks: [{ kind: 'http', url: disk, readOnly: true }],
      // The build takes its snapshot with a network card, and a restore needs the same devices.
      net: SANDBOX_NETWORK,
      onProgress: reportKernelProgress(report),
      onOutput: createLineSplitter({ write: report.line, escapes: ANSI }),
      log: report.line,
      ...(signal && { signal }),
    }
    const resume: ResumeOptions = {
      unkernel: { createKernel, decodeSnapshot },
      snapshot: unpacked,
      disks: [distroDisk, kubbDisk],
      options,
      attempt,
    }

    report.step('resume')
    let kernel = await this.#resume(resume)
    try {
      if (!(await this.#restoreExtensions({ guest: kernel, report }))) {
        // The project may hold part of an archive, which could fail a generation, so this start begins again without them.
        void kernel.stop()
        report.line('Resuming Linux again without the kept extensions')
        kernel = await this.#resume(resume)
        await markSaved(kernel)
      }
      signal?.throwIfAborted()

      report.step('connect')
      report.line(`Opening a connection to the runner on port ${RUNNER_PORT}`)
      const { readable, writable, closed } = await kernel.connect(RUNNER_PORT)
      report.line('Connected, waiting for the runner to answer')

      return { readable, writable, closed }
    } catch (error) {
      void kernel.stop()
      if (this.#kernel === kernel) this.#kernel = undefined
      throw error
    }
  }

  /**
   * Resumes a machine from the snapshot and makes it this sandbox's machine, unless a newer start or a stop replaced
   * the start that asked for it. A restore is used up by one machine, so each resume decodes the snapshot again.
   */
  async #resume({ unkernel, snapshot, disks, options, attempt }: ResumeOptions): Promise<KernelHandle> {
    const restore = unkernel.decodeSnapshot(snapshot)
    restore.disks = disks.map((disk) => disk.snapshotState())
    const kernel = await unkernel.createKernel({ ...options, restore })

    if (attempt !== this.#attempt) {
      void kernel.stop()
      throw new Error('The sandbox was stopped while it started')
    }
    this.#kernel = kernel

    return kernel
  }

  /**
   * Keeps the extension the last `kubb add` installed on this device, by its package name and version, so the next
   * start restores it in about a second instead of installing it again. Call it after an add succeeded. Resolves with
   * the extension, or undefined when no extension changed or no machine runs.
   */
  saveExtension(): Promise<SavedExtension | undefined> {
    const saved = this.#saveExtension(this.#saving)
    this.#saving = settle(saved)

    return saved
  }

  /** Saves once the save before it, `previous`, settled. */
  async #saveExtension(previous: Promise<unknown>): Promise<SavedExtension | undefined> {
    await previous
    if (!this.#kernel) return undefined

    const changes = await packChanges(this.#kernel)
    if (!changes) return undefined

    await this.#extensions.save(changes)

    return changes.extension
  }

  /** Forgets the extensions kept on this device for this Kubb version. A running machine keeps them until it stops. */
  clearExtensions(): Promise<void> {
    return this.#extensions.clear()
  }

  /** Unpacks the kept extensions in order. False when one fails: they are forgotten, and the project may hold part of one. */
  async #restoreExtensions({ guest, report }: { guest: Guest; report: SandboxReporter }): Promise<boolean> {
    const saved = await this.#listExtensions()
    try {
      for (const { name, version, archive } of saved) {
        await unpackChanges({ guest, archive })
        report.line(`Restored ${name} ${version}, added on an earlier visit`)
      }
    } catch (error) {
      // What the archives hold is never needed: the visitor can add the extension again.
      report.line(`${error instanceof Error ? error.message : String(error)}. Forgot the kept extensions.`)
      await settle(this.#extensions.clear())

      return false
    }
    await markSaved(guest)

    return true
  }

  /** The kept extensions, or none when Cache Storage fails, since a start never needs them. */
  async #listExtensions(): Promise<Array<KeptExtension>> {
    try {
      return await this.#extensions.list()
    } catch {
      return []
    }
  }

  /** Stops the machine, which ends the connection. Does nothing when no machine runs. */
  stop(): void {
    this.#attempt++
    void this.#kernel?.stop()
    this.#kernel = undefined
  }
}

export function createSandbox(options: SandboxOptions): Sandbox {
  return new Sandbox(options)
}
