import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { Diagnostics } from '@kubb/core'
import { define } from 'gunshi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from './index.ts'

vi.mock('./commands/list.ts', () => ({
  command: define({
    name: 'list',
    run: () => {
      throw new Diagnostics.Error({ code: Diagnostics.code.registryFailed, severity: 'error', message: 'The registry is down.', help: 'Try again later.' })
    },
  }),
}))

describe('run', () => {
  let errors: Array<string>

  beforeEach(() => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    errors = []
    vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(stripVTControlCharacters(args.join(' '))))
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    process.exitCode = undefined
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('prints an error a command throws once, as a diagnostic, and sets exit code 1', async () => {
    await expect(run(['list'])).resolves.toBeUndefined()

    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/^error KUBB_\w+: The registry is down\./)
    expect(errors[0]).toContain('fix: Try again later.')
    expect(errors[0]).not.toContain('    at ')
    expect(process.exitCode).toBe(1)
  })
})
