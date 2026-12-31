import { afterEach, describe, expect, it, vi } from 'vitest'

const parser = vi.hoisted(() => ({ error: undefined as Error | undefined }))

vi.mock('../../typescript/parser.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../typescript/parser.ts')>()
  return {
    ...original,
    parse: (...args: Parameters<typeof original.parse>) => {
      if (parser.error) throw parser.error
      return original.parse(...args)
    },
  }
})

const { parseExpression, parseSource } = await import('./source-nodes.ts')

afterEach(() => {
  parser.error = undefined
})

describe('parseSource', () => {
  it('tells a parser crash on the file apart from a native binding that cannot load', () => {
    parser.error = new RangeError('Maximum call stack size exceeded')
    expect(parseSource('export default {}')).toStrictEqual({ reason: 'the config parser failed on this file: Maximum call stack size exceeded' })

    parser.error = Object.assign(new Error('Cannot find native binding'), { code: 'MODULE_NOT_FOUND' })
    expect(parseSource('export default {}')).toStrictEqual({ reason: 'the config parser could not load on this platform: Cannot find native binding' })
  })
})

describe('parseExpression', () => {
  it('returns undefined for two statements', () => {
    expect(parseExpression('a()\nb()')).toBeUndefined()
  })
})
