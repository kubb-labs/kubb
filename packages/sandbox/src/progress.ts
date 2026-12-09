import type { BootProgress } from 'unkernel/web'

export const formatMegabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/**
 * One download's progress as a line, or `undefined` between the quarter marks, so a download writes a handful of
 * lines instead of one per chunk.
 */
export function describeDownload({ what, loaded, total, done }: { what: string; loaded: number; total: number; done: boolean }, lastQuarter: number) {
  if (done) return { line: `Downloaded ${what} (${formatMegabytes(loaded)})`, quarter: 4 }
  if (!total) return undefined
  const quarter = Math.floor((loaded / total) * 4)
  if (quarter <= lastQuarter) return undefined

  return { line: `Downloading ${what}: ${formatMegabytes(loaded)} of ${formatMegabytes(total)}`, quarter }
}

/** A step of Unkernel's boot as a line. Downloads go through `describeDownload`. */
export function describeBootProgress(progress: Exclude<BootProgress, { stage: 'download' }>): string {
  switch (progress.stage) {
    case 'worker':
      return `Started the kernel worker${progress.jspi ? '' : ' (no JSPI)'}`
    case 'compile':
      return 'Compiling the kernel'
    case 'compiled':
      return `Compiled the kernel in ${Math.round(progress.ms)} ms`
    case 'memory':
      return `Reserved ${progress.mib} MiB of memory${progress.mib < progress.requestedMiB ? ` of the ${progress.requestedMiB} MiB asked for` : ''}`
    case 'instantiate':
      return 'Loading the kernel'
    case 'start':
      return 'Started the kernel'
  }
}

/** The uptime the kernel puts before each of its messages, such as `[   16.778428] `. */
const KERNEL_TIMESTAMP = /^\[\s*\d+\.\d+\]\s*/

/**
 * Splits console bytes into plain-text lines as they stream in, without what `escapes` matches (a global pattern, such
 * as Unkernel's `ANSI`), carriage returns, or the kernel's uptime, which counts from the boot that took the snapshot.
 */
export function createLineSplitter(write: (line: string) => void, escapes: RegExp) {
  const decoder = new TextDecoder()
  let pending = ''

  return (bytes: Uint8Array) => {
    const text = pending + decoder.decode(bytes, { stream: true }).replace(escapes, '').replaceAll('\r', '')
    const lines = text.split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) {
      const text = line.replace(KERNEL_TIMESTAMP, '')
      if (text.trim()) write(text)
    }
  }
}
