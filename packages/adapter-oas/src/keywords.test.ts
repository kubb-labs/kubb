import { describe, expect, it } from 'vitest'
import { readDiscriminator } from './keywords.ts'

describe('readDiscriminator', () => {
  it.each([
    {
      title: 'schema names as refs',
      value: { propertyName: 'kind', mapping: { dog: 'Dog', cat: '#/components/schemas/Cat' }, defaultMapping: 'Other' },
      expected: {
        propertyName: 'kind',
        mapping: { dog: '#/components/schemas/Dog', cat: '#/components/schemas/Cat' },
        defaultRef: '#/components/schemas/Other',
      },
    },
    { title: 'only a default', value: { defaultMapping: '#/components/schemas/Other' }, expected: { defaultRef: '#/components/schemas/Other' } },
    { title: 'nothing from the string of Swagger 2.0', value: 'type', expected: undefined },
  ])('reads $title', ({ value, expected }) => {
    expect(readDiscriminator(value)).toEqual(expected)
  })
})
