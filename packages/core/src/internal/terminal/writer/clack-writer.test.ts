import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const writerUrl = pathToFileURL(path.join(import.meta.dirname, 'clack-writer.ts')).href

/** Runs `code` in its own process, with a `spinner` from the writer. */
function exitCodeAfter(code: string): number | null {
  const script = `import { clackWriter } from ${JSON.stringify(writerUrl)}\nconst spinner = clackWriter.spinner()\n${code}`
  return spawnSync(process.execPath, ['--input-type=module', '--eval', script]).status
}

describe('clackWriter.spinner', () => {
  // clack answers Ctrl+C with `process.exit(0)` while a spinner shows.
  it('exits with 130 when clack ends the process while the spinner shows', () => {
    expect(exitCodeAfter(`spinner.start('Loading'); process.exit(0)`)).toBe(130)
  })

  it.each(['stop', 'error', 'clear'])('keeps the exit code of the command after %s', (method) => {
    expect(exitCodeAfter(`spinner.start('Loading'); spinner.${method}('Done'); process.exit(0)`)).toBe(0)
  })

  it('keeps a failing exit code while the spinner shows', () => {
    expect(exitCodeAfter(`spinner.start('Loading'); process.exit(1)`)).toBe(1)
  })
})
