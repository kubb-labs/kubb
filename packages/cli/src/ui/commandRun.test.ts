import { createTimeline } from '@internals/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emitRunEvent, withCommandRun } from './commandRun.ts'
import { logBlock, logStep, logWarn } from './log.ts'
import { withSpinner } from './spinner.ts'
import { logCommandSummary } from './summary.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('withCommandRun', () => {
  it('starts the run with its command and sends what the helpers print as events', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})

    const run = await withCommandRun({ command: 'add' }, async (current) => {
      await withSpinner({ step: 'registry', message: 'Reading the registry', promise: Promise.resolve() })
      logStep('Plugin plugin-ts v5.1.0')
      logBlock(['  Packages  @kubb/plugin-ts'])
      logWarn('Could not edit kubb.config.ts')
      logCommandSummary({ title: 'Plugin added', status: 'warning', hrStart: process.hrtime(), lines: ['  Config  edit it by hand'] })

      return current
    })

    expect(run.events.map(({ type, data }) => [type, data])).toStrictEqual([
      ['kubb:start', { command: 'add', kubbVersion: expect.any(String), capabilities: [] }],
      ['kubb:step:start', { step: 'registry', label: 'Reading the registry' }],
      ['kubb:step:end', { step: 'registry' }],
      ['kubb:message', { level: 'success', message: 'Plugin plugin-ts v5.1.0' }],
      ['kubb:message', { level: 'info', message: 'Packages  @kubb/plugin-ts', details: [] }],
      ['kubb:message', { level: 'warn', message: 'Could not edit kubb.config.ts' }],
      ['kubb:result', { status: 'warning', label: 'Plugin added', details: ['Config  edit it by hand'], duration: expect.any(Number) }],
    ])
  })

  it('sends events a timeline reads as steps', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})

    const run = await withCommandRun({ command: 'remove' }, async (current) => {
      await withSpinner({ step: 'registry', message: 'Reading the registry', promise: Promise.resolve() })
      logCommandSummary({ title: 'Plugin removed', status: 'success', hrStart: process.hrtime(), lines: [] })

      return current
    })

    expect(createTimeline(run.events).steps.map(({ status, label }) => [status, label])).toStrictEqual([
      ['done', 'Reading the registry'],
      ['done', 'Plugin removed'],
    ])
  })

  it('leaves a step that failed without an end, so it reads as failed', async () => {
    const run = await withCommandRun({ command: 'update' }, async (current) => {
      await withSpinner({ step: 'registry', message: 'Checking the registry', promise: Promise.reject(new Error('offline')) }).catch(() => {})
      emitRunEvent({ type: 'kubb:result', data: { status: 'failed', label: 'Update failed', duration: 1 } })

      return current
    })

    expect(createTimeline(run.events).steps.map(({ status, label }) => [status, label])).toStrictEqual([
      ['failed', 'Checking the registry failed'],
      ['failed', 'Update failed'],
    ])
  })

  it('sends nothing outside a run', () => {
    expect(() => emitRunEvent({ type: 'kubb:message', data: { level: 'info', message: 'alone' } })).not.toThrow()
  })
})
