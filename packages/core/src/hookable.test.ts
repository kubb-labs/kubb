import { describe, expect, it, vi } from 'vitest'
import { Hookable } from './hookable.ts'

type TestHooks = {
  test: [string, number]
}

describe('Hookable', () => {
  it('wraps a rejecting listener with the hook name and stops calling later listeners', async () => {
    const hooks = new Hookable<TestHooks>()
    const cause = new Error('listener failed')
    const second = vi.fn()

    hooks.hook('test', () => {
      throw cause
    })
    hooks.hook('test', second)

    await expect(hooks.callHook('test', 'hello', 42)).rejects.toMatchObject({ message: 'Error in async listener for "test"' })
    await expect(hooks.callHook('test', 'hello', 42)).rejects.toMatchObject({ cause })
    expect(second).not.toHaveBeenCalled()
  })

  it('removes only the listener whose remover is called', async () => {
    const hooks = new Hookable<TestHooks>()
    const removed = vi.fn()
    const kept = vi.fn()

    const remove = hooks.hook('test', removed)
    hooks.hook('test', kept)
    remove()
    await hooks.callHook('test', 'hello', 42)

    expect(removed).not.toHaveBeenCalled()
    expect(kept).toHaveBeenCalledWith('hello', 42)
  })
})
