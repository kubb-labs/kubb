import { afterEach, describe, expect, it, vi } from 'vitest'

const parser = vi.hoisted(() => ({ error: undefined as Error | undefined }))

vi.mock('yuku', async (importOriginal) => {
  const original = await importOriginal<typeof import('yuku')>()
  return {
    ...original,
    parse: (...args: Parameters<typeof original.parse>) => {
      if (parser.error) throw parser.error
      return original.parse(...args)
    },
  }
})

const { nodeTypes, parseExpression, parseSource } = await import('./ast.ts')

afterEach(() => {
  parser.error = undefined
})

describe('parseSource', () => {
  it('returns the program and comments of a TypeScript module', () => {
    const parsed = parseSource(`// kubb\nexport default (defineConfig({}) satisfies object)\n`)

    expect('reason' in parsed).toBe(false)
    if ('reason' in parsed) return
    expect(parsed.comments.map((comment) => comment.value)).toStrictEqual([' kubb'])
    expect(parsed.program.body[0]?.type).toBe(nodeTypes.exportDefaultDeclaration)
  })

  it('returns a reason instead of throwing on a syntax error', () => {
    expect(parseSource('export default {')).toStrictEqual({ reason: 'the config file could not be parsed' })
  })

  it('tells a parser crash on the file apart from a native binding that cannot load', () => {
    parser.error = new RangeError('Maximum call stack size exceeded')
    expect(parseSource('export default {}')).toStrictEqual({ reason: 'the config parser failed on this file: Maximum call stack size exceeded' })

    parser.error = Object.assign(new Error('Cannot find native binding'), { code: 'MODULE_NOT_FOUND' })
    expect(parseSource('export default {}')).toStrictEqual({ reason: 'the config parser could not load on this platform: Cannot find native binding' })
  })
})

describe('parseExpression', () => {
  it('reads a single expression without its parentheses', () => {
    expect(parseExpression(`(pluginTs({ output: './gen' }))`)?.type).toBe(nodeTypes.callExpression)
  })

  it.each([
    { title: 'two statements', source: 'a()\nb()' },
    { title: 'a declaration', source: 'const a = 1' },
    { title: 'a syntax error', source: 'pluginTs({' },
  ])('returns undefined for $title', ({ source }) => {
    expect(parseExpression(source)).toBeUndefined()
  })
})
