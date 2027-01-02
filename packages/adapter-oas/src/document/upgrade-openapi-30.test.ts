import { readFileSync } from 'node:fs'
import { upgrade } from '@scalar/openapi-upgrader'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { upgradeOpenApi30 } from './upgrade-openapi-30.ts'

const binary = { type: 'string', format: 'binary' }

function specOf(parts: Record<string, unknown>): Record<string, unknown> {
  return { openapi: '3.0.3', info: { title: 't', version: '1' }, paths: {}, ...parts }
}

// `@scalar/openapi-upgrader` is the reference: it converts a whole document the same way, in three walks.
const specs: Record<string, () => Record<string, unknown>> = {
  'a large spec': () => load(readFileSync(new URL('../../mocks/openapi30.yaml', import.meta.url), 'utf8')) as Record<string, unknown>,
  'the pet store': () => load(readFileSync(new URL('../../mocks/pet-store.yaml', import.meta.url), 'utf8')) as Record<string, unknown>,
  'nullable unions and refs into them': () =>
    specOf({
      components: {
        schemas: {
          One: { nullable: true, description: 'one', allOf: [{ type: 'object', properties: { a: { type: 'string', nullable: true } } }] },
          Many: { nullable: true, allOf: [{ type: 'string' }], oneOf: [{ minLength: 1 }, { nullable: true, description: 'or null' }] },
          Ref: { $ref: '#/components/schemas/One/allOf/0', nullable: true },
          Deep: { properties: { a: { $ref: '#/components/schemas/One/allOf/0/properties/a' }, b: { $ref: '#/components/schemas/Many/oneOf/0' } } },
          Untyped: { nullable: true },
        },
      },
    }),
  'names that look like keywords': () =>
    specOf({
      components: {
        schemas: {
          example: { type: 'object', properties: { nullable: { type: 'string', nullable: true }, example: { type: 'integer', example: 1 }, 'x-a': binary } },
          default: { type: 'string', nullable: true, default: { nullable: true }, example: { type: 'string', nullable: true } },
        },
      },
    }),
  'binary bodies and parts': () =>
    specOf({
      paths: {
        '/files': {
          post: {
            requestBody: { content: { 'image/png': { schema: binary }, 'multipart/form-data': { schema: { properties: { file: binary } }, example: 'x' } } },
            responses: { default: { description: 'ok', content: { 'text/plain': { schema: { type: 'string', format: 'byte', nullable: true } } } } },
          },
        },
      },
    }),
  'parts that a Scalar bundle keeps under x-ext': () =>
    specOf({
      'x-webhooks': { added: { post: { parameters: [{ $ref: '#/x-ext/limit' }], responses: {} } } },
      components: { schemas: { Pet: { $ref: '#/x-ext/pet' } } },
      'x-ext': {
        limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, exclusiveMinimum: true }, example: 2 },
        pet: { type: 'object', properties: { photo: binary, owner: { $ref: '#/x-ext/people/Owner' } } },
        people: { Owner: { type: 'string', nullable: true } },
        unused: { type: 'string', nullable: true },
      },
    }),
}

describe('upgradeOpenApi30', () => {
  it.each(Object.entries(specs))('converts %s like @scalar/openapi-upgrader', (_name, spec) => {
    expect(upgradeOpenApi30(spec())).toStrictEqual(upgrade(spec(), '3.1'))
  })

  it('leaves the parameters of a link and a part of another version as written', () => {
    const links = { next: { operationId: 'list', parameters: { filter: { ...binary, nullable: true } } } }
    const other = { openapi: '3.1.0', Pet: { type: 'string', nullable: true } }
    const upgraded = upgradeOpenApi30(specOf({ components: { links, schemas: { Pet: { $ref: '#/x-ext/other/Pet' } } }, 'x-ext': { other } }))

    expect(upgraded).toMatchObject({ components: { links }, 'x-ext': { other } })
  })

  it('converts a schema that two places share for each of them', () => {
    const upgraded = upgradeOpenApi30(
      specOf({ components: { schemas: { File: binary }, requestBodies: { Upload: { content: { 'image/png': { schema: binary } } } } } }),
    )

    expect(upgraded.components).toStrictEqual({
      schemas: { File: { contentMediaType: 'application/octet-stream' } },
      requestBodies: { Upload: { content: { 'image/png': { schema: {} } } } },
    })
    expect(binary).toStrictEqual({ type: 'string', format: 'binary' })
  })
})
