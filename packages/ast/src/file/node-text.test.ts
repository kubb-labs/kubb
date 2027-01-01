import { describe, expect, it } from 'vitest'
import type { CodeNode } from '../nodes/code.ts'
import { getText } from './node-text.ts'

const text = (value: string) => ({ kind: 'Text', value }) as CodeNode
const fn = (fields: object, nodes: Array<CodeNode> = []) => ({ kind: 'Function', name: 'f', ...fields, nodes }) as unknown as CodeNode

describe('getText', () => {
  it('joins the text fields and the nested nodes with a line break', () => {
    const nodes = [fn({ params: ['a: Pet', 'b: Owner'], returnType: 'Result' }, [text('return a'), { kind: 'Break' }, text('// done')]), text('Pet')]

    expect(getText(nodes)).toBe('a: Pet, b: Owner\nResult\nreturn a\n// done\nPet')
  })

  it('adds no line for nested nodes whose whole text is empty', () => {
    expect(getText([text('before'), fn({}, [fn({ params: [] })]), text('after')])).toBe('before\nafter')
    expect(getText([fn({}, [fn({ params: [] }), fn({ params: [] })])])).toBe('\n')
  })

  it('returns an empty string without nodes', () => {
    expect(getText(undefined)).toBe('')
    expect(getText([])).toBe('')
  })
})
