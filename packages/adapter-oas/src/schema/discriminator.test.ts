import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { patchDiscriminatorNode } from './discriminator.ts'

describe('patchDiscriminatorNode', () => {
  it('intersects a ref alias with the discriminant and keeps the annotations on the alias', () => {
    const alias = ast.factory.createSchema({
      type: 'ref',
      name: 'Wrapper',
      ref: '#/components/schemas/Target',
      description: 'A wrapper',
    })

    const patched = patchDiscriminatorNode(alias, { propertyName: 'kind', enumValues: ['two'] })

    expect(patched).toMatchObject({
      type: 'intersection',
      name: 'Wrapper',
      description: 'A wrapper',
      members: [
        { type: 'ref', name: 'Target', ref: '#/components/schemas/Target' },
        { type: 'object', properties: [{ name: 'kind', required: true, schema: { type: 'enum', enumValues: ['two'] } }] },
      ],
    })
    expect(ast.schema.narrow(patched, 'intersection')?.members?.[0]).not.toHaveProperty('description')
  })
})
