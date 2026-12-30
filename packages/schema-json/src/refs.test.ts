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

  it('says to add a missing schema under the place of the schema prefix', () => {
    const refs = createRefs({ document, schemaPrefix: '#/components/schemas/' })

    expect(() => refs.resolve('#/missing')).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ help: expect.stringContaining('under `components.schemas`') }) }),
    )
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

  it('names the $ref in the chain that has no target', () => {
    expect(() => refs.deref({ $ref: '#/responses/Broken' })).toThrow('Could not find a definition for #/responses/Missing.')
  })

  it('returns null for a loop', () => {
    expect(refs.deref({ $ref: '#/responses/Loop' })).toBeNull()
  })
})
