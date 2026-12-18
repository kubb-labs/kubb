import process from 'node:process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withCommandRun } from '../ui/commandRun.ts'
import { createSummary } from '../ui/summary.ts'
import { forEachId } from './extensionCommand.ts'

afterEach(() => {
  vi.restoreAllMocks()
  process.exitCode = undefined
})

describe('forEachId', () => {
  it('sends an id after the first as a run of its own', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const step = vi.fn()

    const run = await withCommandRun({ command: 'add' }, async (current) => {
      await forEachId({ command: 'add', ids: ['acme/one', 'acme/two'], entries: [], summary: createSummary(process.hrtime()), step })

      return current
    })

    const results = run.events.filter(({ type }) => type === 'kubb:result')
    expect(results.map(({ data }) => data)).toStrictEqual([expect.objectContaining({ status: 'failed', label: 'No extension named acme/one' })])
    expect(step).not.toHaveBeenCalled()
  })
})
