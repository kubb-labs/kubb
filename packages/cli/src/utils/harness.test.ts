import { afterEach, describe, expect, it, vi } from 'vitest'
import { cliHarness, TELEMETRY_URL } from './harness.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('cliHarness', () => {
  it.each(['DO_NOT_TRACK', 'KUBB_DISABLE_TELEMETRY'])('refuses the telemetry host when %s is set', (name) => {
    vi.stubEnv(name, '1')

    expect(cliHarness().allows(TELEMETRY_URL)).toBe(false)
    expect(cliHarness().allows('https://registry.npmjs.org/@kubb/cli/latest')).toBe(true)
  })

  it('allows the telemetry host when neither variable is set', () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')

    expect(cliHarness().allows(TELEMETRY_URL)).toBe(true)
  })

  it('allows a private registry the user set, in CI too', () => {
    vi.stubEnv('CI', '1')

    expect(cliHarness().allows('http://127.0.0.1:4873/index.json')).toBe(false)
    expect(cliHarness({ trusted: ['http://127.0.0.1:4873/index.json'] }).allows('http://127.0.0.1:4873/index.json')).toBe(true)
  })
})
