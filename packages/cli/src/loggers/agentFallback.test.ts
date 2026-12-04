import { Diagnostics, type Diagnostic, Hookable, type KubbHooks } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { installAgentFallback } from './agentFallback.ts'

const problem: Diagnostic = { code: 'KUBB_INVALID_CONFIG', severity: 'error', message: 'output.path is missing' }

function setup() {
  const hooks = new Hookable<KubbHooks>()
  const lines: Array<string> = []
  const fallback = installAgentFallback({ hooks, write: (line) => lines.push(line) })
  return { hooks, lines, fallback }
}

const generation = { config: {} as never }

describe('installAgentFallback', () => {
  it('prints a problem outside a generation in the agent format', async () => {
    const { hooks, lines } = setup()

    await Diagnostics.emit(hooks, problem)

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^error KUBB_INVALID_CONFIG: output.path is missing\n/)
    expect(lines[0]).toContain('docs: https://kubb.dev/')
  })

  it('drops a problem inside a generation that ends, since the reporter prints it', async () => {
    const { hooks, lines } = setup()

    await hooks.callHook('kubb:generation:start', generation)
    await Diagnostics.emit(hooks, problem)
    await hooks.callHook('kubb:generation:end', { ...generation, storage: {} as never, hrStart: process.hrtime() })
    await hooks.callHook('kubb:lifecycle:end')

    expect(lines).toStrictEqual([])
  })

  it.each([
    ['the next generation', (hooks: Hookable<KubbHooks>) => hooks.callHook('kubb:generation:start', generation)],
    ['lifecycle end', (hooks: Hookable<KubbHooks>) => hooks.callHook('kubb:lifecycle:end')],
  ])('prints an error that ended a generation without an end at %s', async (_label, next) => {
    const { hooks, lines } = setup()

    await hooks.callHook('kubb:generation:start', generation)
    await Diagnostics.emit(hooks, new Error('lockfile write failed'))
    expect(lines).toStrictEqual([])
    await next(hooks)

    expect(lines).toStrictEqual([expect.stringContaining('lockfile write failed')])
  })

  it('prints a held error on flush', async () => {
    const { hooks, lines, fallback } = setup()

    await hooks.callHook('kubb:generation:start', generation)
    await Diagnostics.emit(hooks, new Error('aborted'))
    fallback.flush()

    expect(lines).toStrictEqual([expect.stringContaining('aborted')])
  })
})
