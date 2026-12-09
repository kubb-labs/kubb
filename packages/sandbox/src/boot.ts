import type { BootProgress, NetSpec } from 'unkernel/web'
import { version } from '../package.json'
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

/** The connection to the Kubb runner in the sandbox, and a way to stop the machine. */
export type SandboxMachine = {
  readable: ReadableStream<Uint8Array>
  writable: WritableStream<Uint8Array>
  /** Settles once the connection ended, however it ended. */
  closed: Promise<unknown>
  stop: () => void
}

export type BootSandboxOptions = {
  /** Where the sandbox builds are, one folder per Kubb version, such as `/sandbox` for `/sandbox/5.39.0/kubb.snap.gz`. */
  baseUrl: string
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
 * Resumes Linux in this tab with [Unkernel](https://github.com/pithings/unkernel) from the snapshot of this Kubb
 * version, in which the Kubb runner already runs, and connects to it. The page must be cross-origin isolated.
 *
 * @example
 * ```ts
 * const machine = await bootSandbox({ baseUrl: '/sandbox', report: { step: console.info, download: () => {}, line: console.info } })
 * ```
 */
export async function bootSandbox({ baseUrl, report, signal }: BootSandboxOptions): Promise<SandboxMachine> {
  report.step('runtime')
  // Loaded here, so only someone who opens the sandbox downloads the kernel.
  const { ANSI, checkSupport, createKernel, decodeSnapshot, openDistroDisk, openHttpDisk } = await import('unkernel/web')
  signal?.throwIfAborted()
  report.step('support')
  const support = await checkSupport()
  if (!support.ok) throw new Error(`This browser cannot run the sandbox: ${support.problems.join('; ')}`)
  report.line('This browser runs WebAssembly with BigInt and JSPI')

  const url = (file: string) => new URL(`${baseUrl.replace(/\/+$/, '')}/${version}/${file}`, location.href).href
  const [distro, disk, snapshotUrl] = [url('alpine.erofs'), url('kubb.erofs'), url('kubb.snap.gz')]
  report.step('download')
  const { response: snapshot, kept } = await fetchSnapshot(snapshotUrl, signal)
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
  try {
    report.step('connect')
    report.line(`Opening a connection to the runner on port ${RUNNER_PORT}`)
    const { readable, writable, closed } = await kernel.connect(RUNNER_PORT)
    report.line('Connected, waiting for the runner to answer')

    return { readable, writable, closed, stop: () => kernel.stop() }
  } catch (error) {
    kernel.stop()
    throw error
  }
}
