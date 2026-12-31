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

describe('casing of text outside the fast path', () => {
  test.each([
    // a symbol is not a word boundary, takes the place of the first letter, and is removed at the end
    ['$ref', 'ref', 'ref'],
    ['A$', 'A', 'A'],
    ['$ foo', 'Foo', 'Foo'],
    // a word without lowercase letters keeps its casing, a single letter does not
    ['HTTP server', 'HTTPServer', 'HTTPServer'],
    ['A b', 'aB', 'AB'],
    ['2D view', '2DView', '2DView'],
    // an acronym ends before the last capital of the next word
    ['HTTPResponse', 'HTTPResponse', 'HTTPResponse'],
    ['XMLHttpRequest', 'XMLHttpRequest', 'XMLHttpRequest'],
    ['Xml2Json', 'xml2Json', 'Xml2Json'],
    // a status range ends at a capital or a separator, and `2x` is not one
    ['2xxA', '2xxA', '2xxA'],
    ['get 2x', 'get2X', 'Get2X'],
    // every kind of white space separates
    ['a\tb\nc', 'aBC', 'ABC'],
    // text outside ASCII goes through the patterns
    ['café au lait', 'cafAuLait', 'CafAuLait'],
    ['\u00a0hello world\u00a0', 'helloWorld', 'HelloWorld'],
    ['', '', ''],
    ['--', '', ''],
  ])('%j -> %s and %s', (input, camel, pascal) => {
    expect(camelCase(input)).toBe(camel)
    expect(pascalCase(input)).toBe(pascal)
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
