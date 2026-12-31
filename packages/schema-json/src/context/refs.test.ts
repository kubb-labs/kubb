import type { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from './refs.ts'

const document = { $defs: { Pet: { type: 'object', properties: { name: { type: 'string' } } } }, examples: { empty: { value: null }, never: false } }

describe('refs.resolve', () => {
  it.each(['#/$defs/100%', '#/$defs/constructor'])('treats %s as an unresolved ref', ($ref) => {
    const refs = createRefs({ document })

    expect(refs.resolve($ref, { report: false })).toBeUndefined()
    expect(() => refs.resolve($ref)).toThrow(`Could not find a definition for ${$ref}.`)
  })

  it('resolves a target that is the value null, and does not report it as missing', () => {
    const refs = createRefs({ document })

    expect(refs.resolve('#/examples/empty/value')).toBeNull()
  })
})

describe('refs.resolveNode', () => {
  const ref = '#/$defs/Pet'
  const node = { type: 'string' } as ast.SchemaNode

  it('ends the cycle guard when the converter throws, so the next call parses the ref', () => {
    const refs = createRefs({ document })
    const parse = (): ast.SchemaNode => {
      throw new TypeError('converter bug')
    }

    expect(() => refs.resolveNode(ref, parse)).toThrow('converter bug')
    expect(refs.resolveNode(ref, () => node)).toBe(node)
  })
})

describe('refs.deref', () => {
  const responses = {
    Alias: { $ref: '#/responses/Pets' },
    Pets: { description: 'Every pet' },
    Broken: { $ref: '#/responses/Missing' },
    Loop: { $ref: '#/responses/Back' },
    Back: { $ref: '#/responses/Loop' },
  }
  const refs = createRefs({ document: { responses } })

  it('follows a $ref that points at another $ref', () => {
    expect(refs.deref({ $ref: '#/responses/Alias' })).toBe(responses.Pets)
  })

  it('returns undefined for a loop', () => {
    expect(refs.deref({ $ref: '#/responses/Loop' })).toBeUndefined()
  })

  it('keeps a falsy target, such as a false schema or the value null', () => {
    const falsy = createRefs({ document })

    expect(falsy.deref({ $ref: '#/examples/never' })).toBe(false)
    expect(falsy.deref({ $ref: '#/examples/empty/value' })).toBeNull()
  })
})
