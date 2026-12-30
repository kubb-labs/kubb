import { stripVTControlCharacters } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as terminal from '@internals/shared/cli'
import * as updateCheck from './updateCheck.ts'
import { startUpdateNotice } from './updateNotice.ts'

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

describe('startUpdateNotice', () => {
  it('says how to update when npm has a newer version', async () => {
    stubTerminal(true)
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('5.34.0')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await startUpdateNotice({ current: '5.14.2' }).print()

    expect(stripVTControlCharacters(error.mock.calls.flat().join(''))).toBe(
      '\nUpdate available: v5.14.2 → v5.34.0. Update the kubb package, then run kubb update.',
    )
  })

  it('prints nothing when the running version is the latest', async () => {
    stubTerminal(true)
    vi.spyOn(updateCheck, 'getLatestVersion').mockResolvedValue('5.34.0')
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await startUpdateNotice({ current: '5.34.0' }).print()

    expect(error).not.toHaveBeenCalled()
  })

  it('skips the check when stderr is not a terminal', async () => {
    stubTerminal(false)
    const check = vi.spyOn(updateCheck, 'getLatestVersion')

    await startUpdateNotice({ current: '5.14.2' }).print()

    expect(check).not.toHaveBeenCalled()
  })
})
