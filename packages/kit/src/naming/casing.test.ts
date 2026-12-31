import { describe, expect, test } from 'vitest'
import { capitalize, screamingSnake, snake } from './casing.ts'

describe('snake casing', () => {
  test.each([
    // separators
    ['FILE.UPLOADED', 'file_uploaded'],
    ['pets/{id}:list', 'pets_id_list'],
    // PascalCase input
    ['PetType', 'pet_type'],
    // acronyms, including plurals and a lowercase run after them
    ['HTTPResponse', 'http_response'],
    ['URLs', 'urls'],
    ['OAuth2Token', 'oauth2_token'],
    // a digit followed by an uppercase word starts a new word, a digit-letter token stays whole
    ['sensor2Reading', 'sensor2_reading'],
    ['v1alpha1', 'v1alpha1'],
    ['COOL_2D_DRAWING', 'cool_2d_drawing'],
  ])('snake(%s) -> %s', (input, expected) => {
    expect(snake(input)).toBe(expected)
  })

  test('snake case with a prefix or suffix', () => {
    expect(snake('tag', { prefix: 'create' })).toBe('create_tag')
    expect(snake('tag', { suffix: 'schema' })).toBe('tag_schema')
    expect(screamingSnake('tag', { prefix: 'create' })).toBe('CREATE_TAG')
    expect(screamingSnake('tag', { suffix: 'schema' })).toBe('TAG_SCHEMA')
  })
})

describe('capitalize', () => {
  test('uppercases only the first character', () => {
    expect(capitalize('getPetById')).toBe('GetPetById')
    expect(capitalize('')).toBe('')
  })
})
