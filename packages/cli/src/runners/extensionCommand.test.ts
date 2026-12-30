import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSummary } from '../ui/summary.ts'
import { forEachId } from './extensionCommand.ts'

afterEach(() => {
  process.exitCode = undefined
})

describe('forEachId', () => {
  it('prints an outcome for each id the registry does not have, without running the step', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const step = vi.fn()

    await forEachId({ command: 'add', ids: ['acme/one', 'acme/two'], entries: [], summary: createSummary(process.hrtime()), step })

    const printed = stripVTControlCharacters(log.mock.calls.flat().join('\n'))
    expect(printed).toContain('No extension named acme/one')
    expect(printed).toContain('No extension named acme/two')
    expect(step).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
  })
})
