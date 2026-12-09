import { describe, expect, it } from 'vitest'
import { createLineSplitter, describeBootProgress, describeDownload } from './progress.ts'

/** The color codes the runner's output carries, as Unkernel's `ANSI` matches them. */
const ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

describe('describeDownload', () => {
  const MB = 1024 * 1024

  it('writes a line at each quarter and once when done', () => {
    expect(describeDownload({ what: 'the snapshot', loaded: 1 * MB, total: 8 * MB, done: false, lastQuarter: -1 })).toStrictEqual({
      line: 'Downloading the snapshot: 1.0 MB of 8.0 MB',
      quarter: 0,
    })
    expect(describeDownload({ what: 'the snapshot', loaded: 1.5 * MB, total: 8 * MB, done: false, lastQuarter: 0 })).toBeUndefined()
    expect(describeDownload({ what: 'the snapshot', loaded: 2 * MB, total: 8 * MB, done: false, lastQuarter: 0 })?.quarter).toBe(1)
    expect(describeDownload({ what: 'the snapshot', loaded: 8 * MB, total: 8 * MB, done: true, lastQuarter: 3 })?.line).toBe('Downloaded the snapshot (8.0 MB)')
  })

  it('waits for the end when the size is unknown', () => {
    expect(describeDownload({ what: 'the kernel', loaded: MB, total: 0, done: false, lastQuarter: -1 })).toBeUndefined()
  })
})

describe('describeBootProgress', () => {
  it('says when less memory was reserved than asked for', () => {
    expect(describeBootProgress({ stage: 'memory', mib: 512, requestedMiB: 1024, failures: [], memory64: true })).toBe(
      'Reserved 512 MiB of memory of the 1024 MiB asked for',
    )
  })
})

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe('createLineSplitter', () => {
  it('writes whole lines across chunks without escapes or blank lines', () => {
    const lines: Array<string> = []
    const write = createLineSplitter({ write: (line) => lines.push(line), escapes: ESCAPES })
    write(encode('\u001B[32mkubb\u001B[0m runner sta'))
    write(encode('rted\r\n\nlistening'))

    expect(lines).toStrictEqual(['kubb runner started'])
    write(encode(' on 7000\n'))

    expect(lines).toStrictEqual(['kubb runner started', 'listening on 7000'])
  })

  it('drops the uptime before kernel messages', () => {
    const lines: Array<string> = []
    const write = createLineSplitter({ write: (line) => lines.push(line), escapes: ESCAPES })
    write(encode('[   16.778428] random: crng reseeded due to virtual machine fork\n[ 0.000000]\n'))

    expect(lines).toStrictEqual(['random: crng reseeded due to virtual machine fork'])
  })
})
