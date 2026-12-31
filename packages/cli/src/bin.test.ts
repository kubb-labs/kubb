import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { satisfies } from 'verkit'
import { describe, expect, it, vi } from 'vitest'
import { engines } from '../package.json'

// Runs the check at the top of a bin file, up to its first import, and returns the message for a rejected version.
function checkNode(bin: string, version: string, runtime: { bun?: string; deno?: string } = {}): string | undefined {
  const source = readFileSync(new URL(bin, import.meta.url), 'utf8')
  const check = source.slice(source.indexOf('const [major'), source.indexOf('// Mapping'))
  const error = vi.fn()
  const exit = vi.fn()
  runInNewContext(check, { process: { versions: { node: version, ...runtime }, exit }, console: { error } })

  return exit.mock.calls.length ? (error.mock.calls[0]?.[0] as string) : undefined
}

describe.each(['../bin/kubb.js'])('%s', (bin) => {
  it.each(['22.24.0', '23.11.1', '24.0.0', '25.0.0', '26.15.1', '26.16.0', '27.0.0'])('checks Node.js %s like `engines`', (version) => {
    const refusal = expect.stringContaining(`This is Node.js ${version}.`)
    const message = checkNode(bin, version)

    expect(message).toStrictEqual(satisfies(version, engines.node) ? undefined : refusal)
  })

  it.each(['26.0.0', '26.14.3', '26.15.0', '26.15.0-nightly20261201abcdef'])('refuses Node.js %s, which has CVE-2026-143945', (version) => {
    expect(checkNode(bin, version)).toContain(`Kubb does not run on Node.js ${version}`)
  })

  it.each([{ bun: '1.5.0' }, { deno: '2.6.0' }])('runs on %o, which only emulates Node.js 26.12.1', (runtime) => {
    expect(checkNode(bin, '26.12.1', runtime)).toBeUndefined()
  })
})
