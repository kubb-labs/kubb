import { describe, expect, it, vi } from 'vitest'
import * as terminal from '@internals/shared/cli'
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
    using _rich = vi.spyOn(terminal, 'isRichOutput').mockReturnValue(false)
    expect(getBanner('5.0.0', 'generate')).toBe('Kubb CLI v5.0.0')
  })

  it('draws a static mascot in a wide color terminal', () => {
    using _rich = vi.spyOn(terminal, 'isRichOutput').mockReturnValue(true)
    using _tty = fakeTerminal({ hasColors: () => true, columns: 200 })
    const banner = getBanner('5.0.0', 'generate')
    expect(banner).toContain('KUBB v5.0.0')
    expect(banner).toContain('kubb generate')
  })

  it('draws the head five rows tall in the exact game colors on a 24-bit terminal', () => {
    using _rich = vi.spyOn(terminal, 'isRichOutput').mockReturnValue(true)
    using _tty = fakeTerminal({ hasColors: () => true, columns: 200 })
    const banner = getBanner('5.0.0', 'generate')
    expect(banner.split('\n')).toHaveLength(6)
    expect(banner).toContain('48;2;255;243;206')
  })

  it('falls back to xterm-256 codes without 24-bit color', () => {
    using _rich = vi.spyOn(terminal, 'isRichOutput').mockReturnValue(true)
    using _tty = fakeTerminal({ hasColors: (count: number) => count <= 256, columns: 200 })
    const banner = getBanner('5.0.0', 'generate')
    // Only the head uses code 230, the highlight; the title also uses the hoodie's 208.
    expect(banner).toContain('48;5;230')
    expect(banner).not.toContain('38;2;')
  })
})
