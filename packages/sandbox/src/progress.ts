import type { BootProgress } from 'unkernel/web'

/** A line that reports a download, and the quarter of it the line marks. */
export type DownloadLine = { line: string; quarter: number }

export type DescribeDownloadOptions = {
  /** What downloads, such as `the snapshot`. */
  what: string
  loaded: number
  /** The size, or 0 when the server sent none. */
  total: number
  done: boolean
  /** The quarter the last line marked, or -1 before the first. */
  lastQuarter: number
}

export type LineSplitterOptions = {
  write: (line: string) => void
  /** A global pattern of the escapes to drop, such as Unkernel's `ANSI`. */
  escapes: RegExp
}

/** A boot progress event other than a download, which `describeDownload` words. */
export type BootStep = Exclude<BootProgress, { stage: 'download' }>

/** The uptime the kernel puts before each of its messages, such as `[   16.778428] `. */
const KERNEL_TIMESTAMP = /^\[\s*\d+\.\d+\]\s*/

const BOOT_LINES = {
  worker: (progress) => `Started the kernel worker${progress.jspi ? '' : ' (no JSPI)'}`,
  compile: () => 'Compiling the kernel',
  compiled: (progress) => `Compiled the kernel in ${Math.round(progress.ms)} ms`,
  memory: (progress) => `Reserved ${progress.mib} MiB of memory${progress.mib < progress.requestedMiB ? ` of the ${progress.requestedMiB} MiB asked for` : ''}`,
  instantiate: () => 'Loading the kernel',
  start: () => 'Started the kernel',
} as const satisfies { [TStage in BootStep['stage']]: (progress: Extract<BootStep, { stage: TStage }>) => string }

export function formatMegabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * One download's progress as a line, or `undefined` between the quarter marks, so a download writes a handful of
 * lines instead of one per chunk.
 */
export function describeDownload({ what, loaded, total, done, lastQuarter }: DescribeDownloadOptions): DownloadLine | undefined {
  if (done) return { line: `Downloaded ${what} (${formatMegabytes(loaded)})`, quarter: 4 }
  if (!total) return undefined

  const quarter = Math.floor((loaded / total) * 4)
  if (quarter <= lastQuarter) return undefined

  return { line: `Downloading ${what}: ${formatMegabytes(loaded)} of ${formatMegabytes(total)}`, quarter }
}

/** A step of Unkernel's boot as a line. Downloads go through `describeDownload`. */
export function describeBootProgress(progress: BootStep): string {
  const describe = BOOT_LINES[progress.stage] as (progress: BootStep) => string

  return describe(progress)
}

/**
 * Splits console bytes into plain-text lines as they stream in, without the escapes, carriage returns, or the
 * kernel's uptime, which counts from the boot that took the snapshot.
 */
export function createLineSplitter({ write, escapes }: LineSplitterOptions): (bytes: Uint8Array) => void {
  const decoder = new TextDecoder()
  let pending = ''

  return (bytes) => {
    const lines = `${pending}${decoder.decode(bytes, { stream: true })}`.replace(escapes, '').replaceAll('\r', '').split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) {
      const text = line.replace(KERNEL_TIMESTAMP, '')
      if (text.trim()) write(text)
    }
  }
}
