import { describe, expect, it, vi } from 'vitest'
import * as env from '../utils/env.ts'
import { getBanner } from './mascot.ts'

/** Gives the test worker's stdout the terminal members the banner reads, and puts the old ones back on dispose. */
function fakeTerminal(members: Partial<Record<'hasColors' | 'columns', unknown>>): Disposable {
  const previous = Object.keys(members).map((key) => [key, Object.getOwnPropertyDescriptor(process.stdout, key)] as const)
  for (const [key, value] of Object.entries(members)) Object.defineProperty(process.stdout, key, { value, writable: true, configurable: true })

  return {
    [Symbol.dispose]() {
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(process.stdout, key, descriptor)
        if (!descriptor) Reflect.deleteProperty(process.stdout, key)
      }
    },
  }
}

describe('getBanner', () => {
  it('prints a version line without a rich terminal', () => {
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(false)
    expect(getBanner('5.0.0', 'generate')).toBe('Kubb CLI v5.0.0')
  })

  it('draws a static mascot in a wide color terminal', () => {
    using _rich = vi.spyOn(env, 'isRichOutput').mockReturnValue(true)
    using _tty = fakeTerminal({ hasColors: () => true, columns: 200 })
    const banner = getBanner('5.0.0', 'generate')
    expect(banner).toContain('KUBB v5.0.0')
    expect(banner).toContain('kubb generate')
  })
})
