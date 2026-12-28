import type { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from './refs.ts'

const document = { $defs: { Pet: { type: 'object', properties: { name: { type: 'string' } } } } }

describe('refs.resolve', () => {
  it.each(['#/$defs/100%', '#/$defs/constructor'])('treats %s as an unresolved ref', ($ref) => {
    const refs = createRefs({ document })

    expect(refs.resolve($ref, { report: false })).toBeNull()
    expect(() => refs.resolve($ref)).toThrow(`Could not find a definition for ${$ref}.`)
  })

  it.each([
    { schemaPrefix: undefined, place: '$defs' },
    { schemaPrefix: '#/components/schemas/', place: 'components.schemas' },
  ])('says to add a missing schema under $place', ({ schemaPrefix, place }) => {
    const refs = createRefs({ document, schemaPrefix })

    expect(() => refs.resolve('#/missing')).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ help: expect.stringContaining(`under \`${place}\``) }) }),
    )
  })
})

describe('refs.resolveNode', () => {
  const ref = '#/$defs/Pet'
  const node = { type: 'string' } as ast.SchemaNode

  it('throws an error from the converter instead of returning null', () => {
    const refs = createRefs({ document })

    expect(() =>
      refs.resolveNode(ref, () => {
        throw new TypeError('converter bug')
      }),
    ).toThrow('converter bug')
  })

  it('ends the cycle guard when the converter throws, so the next call parses the ref', () => {
    const refs = createRefs({ document })
    const parse = (): ast.SchemaNode => {
      throw new TypeError('converter bug')
    }

    expect(() => refs.resolveNode(ref, parse)).toThrow()
    expect(refs.resolveNode(ref, () => node)).toBe(node)
  })

  it('returns null for a missing ref outside a build', () => {
    const refs = createRefs({ document })

    expect(refs.resolveNode('#/$defs/Missing', () => node)).toBeNull()
  })
})
