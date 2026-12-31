import { stripVTControlCharacters } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as terminal from '@kubb/core/internal/terminal'
import * as latestVersion from './latest-version.ts'
import { startVersionNotice } from './version-notice.ts'

const originalIsTTY = process.stderr.isTTY

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(process.stderr, 'isTTY', { value: originalIsTTY, configurable: true })
})

function stubTerminal(isTTY: boolean) {
  Object.defineProperty(process.stderr, 'isTTY', { value: isTTY, configurable: true })
  // The tests themselves may run under an AI coding agent.
  vi.spyOn(terminal, 'isAgent').mockReturnValue(false)
}

describe('startVersionNotice', () => {
  it('says how to update when npm has a newer version', async () => {
    stubTerminal(true)
    vi.spyOn(latestVersion, 'getLatestVersion').mockResolvedValue('5.34.0')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await startVersionNotice({ current: '5.14.2' }).print()

    expect(stripVTControlCharacters(error.mock.calls.flat().join(''))).toBe(
      '\nUpdate available: v5.14.2 → v5.34.0. Update the kubb package, then run kubb update.',
    )
  })

  it('skips the check when stderr is not a terminal', async () => {
    stubTerminal(false)
    const check = vi.spyOn(latestVersion, 'getLatestVersion')

    await startVersionNotice({ current: '5.14.2' }).print()

    expect(check).not.toHaveBeenCalled()
  })
})
