import { readFileSync } from 'node:fs'
import { satisfies } from 'verkit'
import { describe, expect, it, vi } from 'vitest'
import { engines } from '../package.json'

// Runs the check at the top of a bin file, up to its first import, and returns the message for a rejected version.
function checkNode(bin: string, version: string): string | undefined {
  const source = readFileSync(new URL(bin, import.meta.url), 'utf8')
  const check = source.slice(source.indexOf('const [major'), source.indexOf('// Mapping'))
  const error = vi.fn()
  const exit = vi.fn()
  new Function('process', 'console', check)({ versions: { node: version }, exit }, { error })

  return exit.mock.calls.length ? (error.mock.calls[0]?.[0] as string) : undefined
}

describe.each(['../bin/kubb.js', '../../kubb/bin/kubb.js'])('%s', (bin) => {
  it.each(['22.24.0', '23.11.0', '24.10.0', '24.11.0', '24.24.0', '25.9.0', '26.0.0', '26.15.1', '28.1.0'])('checks Node.js %s like `engines`', (version) => {
    const message = checkNode(bin, version)

    if (satisfies(version, engines.node)) expect(message).toBeUndefined()
    else expect(message).toContain(`This is Node.js ${version}.`)
  })
})
