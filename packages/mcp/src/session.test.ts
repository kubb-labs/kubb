import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindServer, isClaudeCode, reportProgress } from './session.ts'

/** The two parts of a tmcp server the session reads. */
const serverFor = (clientName?: string) => {
  const progress = vi.fn()
  bindServer({ progress, ctx: { sessionInfo: { clientInfo: { name: clientName, version: '1.0.0' } } } } as unknown as Parameters<typeof bindServer>[0])
  return progress
}

describe('session', () => {
  afterEach(() => {
    bindServer(undefined as unknown as Parameters<typeof bindServer>[0])
  })

  it('sends progress through the bound server', () => {
    const progress = serverFor('Cursor')

    reportProgress({ progress: 1, total: 3, message: 'plugin-ts completed in 14ms' })

    expect(progress).toHaveBeenCalledWith(1, 3, 'plugin-ts completed in 14ms')
  })

  it('tells Claude Code apart from other clients by the name it registers', () => {
    for (const name of ['claude-code', 'Claude Code']) {
      serverFor(name)
      expect(isClaudeCode()).toBe(true)
    }

    serverFor('claude-ai')
    expect(isClaudeCode()).toBe(false)
  })

  it('answers false for a client that sends no name', () => {
    serverFor(undefined)

    expect(isClaudeCode()).toBe(false)
  })

  it('does nothing when no server is bound, as when a test calls a tool directly', () => {
    expect(() => reportProgress({ progress: 1, total: 1, message: 'Writing 1 files' })).not.toThrow()
    expect(isClaudeCode()).toBe(false)
  })
})
