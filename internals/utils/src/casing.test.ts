import { describe, expect, test } from 'vitest'
import { camelCase, pascalCase, screamingSnakeCase, snakeCase } from './casing.ts'

describe('casing', () => {
  test.each([
    // already camelCase / PascalCase input
    ['HelloWorld', 'helloWorld'],
    // all-caps acronym preserved
    ['getHTTPSResponse', 'getHTTPSResponse'],
    // digit → letter boundary
    ['get2pet', 'get2Pet'],
    // a status range stays lower case
    ['listPets Status 2xx', 'listPetsStatus2xx'],
    ['get2xxl', 'get2Xxl'],
    // mixed separators
    ['hello-world_foo', 'helloWorldFoo'],
    // special chars stripped (@ is not a separator, just removed)
    ['hello@world', 'helloworld'],
    // dots are treated as a separator and collapsed into a single token
    ['pet.petId', 'petPetId'],
  ])('camelCase(%s) -> %s', (input, expected) => {
    expect(camelCase(input)).toBe(expected)
  })

  test('pascalCase', () => {
    expect(pascalCase('pet pet')).toBe('PetPet')
    expect(pascalCase('is HTML test')).toBe('IsHTMLTest')
    expect(pascalCase('aiType')).toBe('AiType')
    expect(pascalCase('list pets status 2xx')).toBe('ListPetsStatus2xx')
  })
})

describe('casing cache', () => {
  test('keeps results with a prefix or a suffix apart from the bare text', () => {
    expect(pascalCase('status', { prefix: 'Order' })).toBe('OrderStatus')
    expect(pascalCase('status', { suffix: 'Order' })).toBe('StatusOrder')
    expect(pascalCase('status')).toBe('Status')
    expect(camelCase('status', { prefix: 'Order' })).toBe('orderStatus')
  })
})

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
  ])('snakeCase(%s) -> %s', (input, expected) => {
    expect(snakeCase(input)).toBe(expected)
  })

  test('snake case with a prefix or suffix', () => {
    expect(snakeCase('tag', { prefix: 'create' })).toBe('create_tag')
    expect(snakeCase('tag', { suffix: 'schema' })).toBe('tag_schema')
    expect(screamingSnakeCase('tag', { prefix: 'create' })).toBe('CREATE_TAG')
    expect(screamingSnakeCase('tag', { suffix: 'schema' })).toBe('TAG_SCHEMA')
  })
})
