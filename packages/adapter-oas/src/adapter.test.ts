import path from 'node:path'
import { createKubb, memoryStorage } from '@kubb/core'
import { addMacro, addTemplate, ast, createHarness, defineExtension, defineMacro, defineTemplate, type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it, vi } from 'vitest'
import { adapterOas } from './adapter.ts'

const minimalSpec = {
  openapi: '3.0.0',
  info: { title: 'Test API', version: '1.0.0' },
  paths: {
    '/pets': {
      get: {
        operationId: 'listPets',
        responses: { '200': { description: 'ok' } },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        properties: { id: { type: 'string' }, name: { type: 'string' } },
        required: ['id'],
      },
      Category: {
        type: 'object',
        properties: { id: { type: 'integer' } },
      },
    },
  },
} as const

describe('adapterOas.parse', () => {
  it('does not reuse a parse that allowed the project for one that allows no local file', async () => {
    const mocks = path.resolve(import.meta.dirname, '../mocks')
    const withRef = { type: 'path', path: path.join(mocks, 'withExternalFileRef.yaml') } as const
    const adapter = adapterOas({ validate: false })

    await adapter.parse(withRef, { harness: createHarness({ root: mocks }) })

    await expect(adapter.parse(withRef, { harness: createHarness({ root: mocks, security: { read: false }, locked: true }) })).rejects.toThrow(
      /Refused the local file/,
    )
  })

  it('reuses a cached parse only for the same harness', async () => {
    const source = { type: 'path', path: 'https://specs.example.com/openapi.json' } as const
    const serve = () => {
      const fetch = vi.fn(async () => new Response(JSON.stringify(minimalSpec)))
      return { fetch, harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch } } } }) }
    }
    const first = serve()
    const second = serve()
    const adapter = adapterOas({ validate: false })

    await adapter.parse(source, { harness: first.harness })
    await adapter.parse(source, { harness: first.harness })
    await adapter.parse(source, { harness: second.harness })

    expect(first.fetch).toHaveBeenCalledOnce()
    expect(second.fetch).toHaveBeenCalledOnce()
  })

  it('restores the sources and document of a cached parse', async () => {
    const mocks = path.resolve(import.meta.dirname, '../mocks')
    const withRef = { type: 'path', path: path.join(mocks, 'withExternalFileRef.yaml') } as const
    const petStore = { type: 'path', path: path.join(mocks, 'petStore.yaml') } as const
    const adapter = adapterOas({ validate: false })

    await adapter.parse(withRef)
    const withRefDocument = adapter.document
    await adapter.parse(petStore)
    await adapter.parse(withRef)

    expect(adapter.sources).toStrictEqual([withRef.path, path.join(mocks, 'external/pet.yaml')])
    expect(adapter.document).toBe(withRefDocument)
  })

  it('gives two overlapping parses on one instance their own sources and document', async () => {
    const mocks = path.resolve(import.meta.dirname, '../mocks')
    const withRef = { type: 'path', path: path.join(mocks, 'withExternalFileRef.yaml') } as const
    const petStore = { type: 'path', path: path.join(mocks, 'petStore.yaml') } as const
    const adapter = adapterOas({ validate: false })

    const [first, second] = await Promise.all([adapter.parse(withRef), adapter.parse(petStore)])

    expect(first.sources).toStrictEqual([withRef.path, path.join(mocks, 'external/pet.yaml')])
    expect(second.sources).toStrictEqual([petStore.path])
    expect(first.document).not.toBe(second.document)
    expect(first.node).toBe((await adapter.parse(withRef)).node)
  })

  it('emits nested OpenAPI 3.1 definitions and resolves their references', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'Nested definitions', version: '1.0.0' },
        paths: {},
        components: {
          schemas: {
            Box: {
              type: 'object',
              properties: { card: { $ref: '#/components/schemas/Box/$defs/Card' } },
              $defs: {
                Card: {
                  type: 'object',
                  properties: { next: { $ref: '#/components/schemas/Box/$defs/Card' } },
                },
              },
            },
          },
        },
      },
    })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['Box_Card', 'Box'])
    const box = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Box')!,
      'object',
    )
    expect(ast.schema.narrow(box!.properties[0]!.schema, 'ref')).toMatchObject({ targetName: 'Box_Card' })
  })

  it('links each schema, operation, parameter, request body and response to its JSON pointer, also for a renamed schema', async () => {
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Links', version: '1.0.0' },
      paths: {
        '/pets/{id}': {
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          get: {
            operationId: 'getPet',
            parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' } }],
            requestBody: { content: { 'application/json': { schema: { type: 'object' } } } },
            responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } },
          },
        },
      },
      components: {
        schemas: { Pet: { type: 'object' } },
        responses: { Pet: { description: 'ok', content: { 'application/json': { schema: { type: 'string' } } } } },
      },
    }

    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: spec })

    expect(node.schemas.map(({ name, pointer }) => ({ name, pointer }))).toStrictEqual([
      { name: 'PetSchema', pointer: '#/components/schemas/Pet' },
      { name: 'PetResponse', pointer: '#/components/responses/Pet/content/application~1json/schema' },
    ])
    const [operation] = node.operations
    expect(operation?.pointer).toBe('#/paths/~1pets~1{id}/get')
    expect(operation?.responses.map((response) => response.pointer)).toStrictEqual(['#/paths/~1pets~1{id}/get/responses/200'])
    expect(operation?.parameters.map(({ name, pointer }) => ({ name, pointer }))).toStrictEqual([
      { name: 'id', pointer: '#/paths/~1pets~1{id}/parameters/0' },
      { name: 'limit', pointer: '#/paths/~1pets~1{id}/get/parameters/0' },
    ])
    expect(operation?.requestBody?.pointer).toBe('#/paths/~1pets~1{id}/get/requestBody')
  })

  it('sets pointers on nested and operation schemas that locate resolves in the spec text', async () => {
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Nested', version: '1.0.0' },
      paths: {
        '/pets': {
          post: {
            operationId: 'addPet',
            parameters: [{ name: 'tag', in: 'query', schema: { type: 'string' } }],
            requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { name: { type: 'string' } } } } } },
            responses: { '200': { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { type: 'string' } } } } } },
          },
        },
      },
      components: {
        schemas: {
          Pet: { type: 'object', properties: { tags: { type: 'array', items: { type: 'string' } } } },
          Shape: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        },
        responses: {
          Error: { description: 'error', content: { 'application/json': { schema: { type: 'object', properties: { code: { type: 'string' } } } } } },
        },
      },
    }
    const text = JSON.stringify(spec, null, 2)
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({ type: 'data', data: spec })

    const pet = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Pet')!,
      'object',
    )!
    const tags = ast.schema.narrow(pet.properties[0]!.schema, 'array')!
    const error = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Error')!,
      'object',
    )!
    const shape = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Shape')!,
      'union',
    )!
    const [operation] = node.operations
    const body = ast.schema.narrow(operation!.requestBody!.content![0]!.schema!, 'object')!
    const pointers = [
      tags.pointer,
      tags.items![0]!.pointer,
      shape.members![1]!.pointer,
      operation!.parameters[0]!.schema.pointer,
      body.pointer,
      body.properties[0]!.schema.pointer,
      operation!.responses[0]!.content![0]!.schema!.pointer,
      error.properties[0]!.schema.pointer,
    ]

    expect(pointers).toStrictEqual([
      '#/components/schemas/Pet/properties/tags',
      '#/components/schemas/Pet/properties/tags/items',
      '#/components/schemas/Shape/oneOf/1',
      '#/paths/~1pets/post/parameters/0/schema',
      '#/paths/~1pets/post/requestBody/content/application~1json/schema',
      '#/paths/~1pets/post/requestBody/content/application~1json/schema/properties/name',
      '#/paths/~1pets/post/responses/200/content/application~1json/schema',
      '#/components/responses/Error/content/application~1json/schema/properties/code',
    ])
    for (const pointer of pointers) expect(adapter.locate!(text, { kind: 'schema', pointer: pointer! }), pointer).toBeDefined()
  })

  it('parses OpenAPI 3.2 query operations as QUERY', async () => {
    const spec = {
      openapi: '3.2.0',
      info: { title: 'Test API', version: '1.0.0' },
      paths: {
        '/pets/search': {
          query: {
            operationId: 'searchPets',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: { type: 'object', properties: { name: { type: 'string' } } },
                },
              },
            },
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    } as const
    const adapter = adapterOas({ validate: false })

    const { node } = await adapter.parse({ type: 'data', data: spec })

    expect(node.operations).toHaveLength(1)
    expect(node.operations[0]).toMatchObject({ operationId: 'searchPets', method: 'QUERY', path: '/pets/search' })
    expect(node.operations[0]?.requestBody?.content?.[0]?.schema).toBeDefined()
  })

  it('renames a duplicate operationId with a suffix and warns', async () => {
    const ok = { responses: { '200': { description: 'ok' } } }
    const spec = {
      openapi: '3.0.0',
      info: { title: 'Test API', version: '1.0.0' },
      paths: {
        '/a-b': { get: ok },
        '/a/b': { get: ok },
        '/pets': { get: { operationId: 'getPets', ...ok }, post: { operationId: 'getPets', ...ok } },
        '/pets/2': { get: { operationId: 'getPets_2', ...ok } },
        '/pets/3': { get: { operationId: 'get-pets-3', ...ok } },
      },
    }
    const reported: Array<Diagnostic> = []

    const { node } = await Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => adapterOas({ validate: false }).parse({ type: 'data', data: spec }),
    )

    expect(node.operations.map((operation) => operation.operationId)).toEqual(['get_a-b', 'get_a-b_2', 'getPets', 'getPets_4', 'getPets_2', 'get-pets-3'])
    expect(reported.filter((diagnostic) => diagnostic.code === 'KUBB_DUPLICATE_OPERATION_ID')).toMatchObject([
      { severity: 'warning', location: { kind: 'operation', pointer: '#/paths/~1a~1b/get' } },
      { severity: 'warning', location: { kind: 'operation', pointer: '#/paths/~1pets/post' } },
    ])
  })

  it('parses each source when one adapter instance is reused across configs', async () => {
    const other = {
      openapi: '3.0.0',
      info: { title: 'Other API', version: '2.0.0' },
      paths: {},
      components: { schemas: { Order: { type: 'object', properties: { id: { type: 'string' } } } } },
    } as const

    // A `defineConfig` array shares one adapter instance across configs. Each source must produce
    // its own document instead of replaying the first one.
    const adapter = adapterOas({ validate: false })

    const { node: first } = await adapter.parse({ type: 'data', data: minimalSpec })
    const { node: second } = await adapter.parse({ type: 'data', data: other })

    expect(first.schemas.map((s) => s.name)).toStrictEqual(['Pet', 'Category'])
    expect(second.schemas.map((s) => s.name)).toStrictEqual(['Order'])
    expect(second.meta?.title).toBe('Other API')
  })

  it('exposes meta', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({ type: 'data', data: minimalSpec })

    expect(node.meta).toMatchObject({
      baseURL: null,
      title: 'Test API',
      version: '1.0.0',
      servers: [],
    })
    expect(node.meta.auth).toBeUndefined()
    expect(node.meta).not.toHaveProperty('serverIndex')
  })

  it('keeps the configured server index in meta', async () => {
    const adapter = adapterOas({ validate: false, server: { index: 1 } })
    const { node } = await adapter.parse({ type: 'data', data: { ...minimalSpec, servers: [{ url: '/v1' }, { url: '/v2' }] } })

    expect(node.meta.serverIndex).toBe(1)
    expect(node.meta.baseURL).toBe('/v2')
  })

  it('keeps the configured server index when the document has no root servers', async () => {
    const adapter = adapterOas({ validate: false, server: { index: 1 } })
    const { node } = await adapter.parse({ type: 'data', data: minimalSpec })

    expect(node.meta.serverIndex).toBe(1)
  })

  it('carries x-* vendor extensions on the operation and the document root', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        ...minimalSpec,
        'x-org-constants': { retries: 3 },
        paths: {
          '/pets': {
            'x-org-path': true,
            get: { ...minimalSpec.paths['/pets'].get, 'x-org-ignore': true, 'x-org-streaming': false },
            post: { operationId: 'createPet', responses: { '200': { description: 'ok' } } },
          },
        },
      },
    })

    expect(node.meta.extensions).toEqual({ 'x-org-constants': { retries: 3 } })
    expect(node.operations[0]?.extensions).toEqual({ 'x-org-ignore': true, 'x-org-streaming': false })
    expect(node.operations[1]?.extensions).toBeUndefined()
  })

  it('carries x-* vendor extensions on parameters, request bodies, responses and their content', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        ...minimalSpec,
        paths: {
          '/pets': {
            post: {
              operationId: 'createPet',
              parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' }, 'x-param': 1 }],
              requestBody: { 'x-body': 2, content: { 'application/json': { schema: { type: 'object' }, 'x-media': 3 } } },
              responses: { '200': { description: 'ok', 'x-response': 4, content: { 'application/json': { schema: { type: 'object' } } } } },
            },
          },
        },
      },
    })
    const [operation] = node.operations

    expect(operation?.parameters[0]?.extensions).toEqual({ 'x-param': 1 })
    expect(operation?.requestBody?.extensions).toEqual({ 'x-body': 2 })
    expect(operation?.requestBody?.content?.[0]?.extensions).toEqual({ 'x-media': 3 })
    expect(operation?.responses[0]?.extensions).toEqual({ 'x-response': 4 })
    expect(operation?.responses[0]?.content?.[0]?.extensions).toBeUndefined()
  })

  it('lists servers with variable defaults filled in and resolves a referenced security scheme', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        ...minimalSpec,
        servers: [
          { url: 'https://{env}.example.com', description: 'Main', variables: { env: { default: 'api' } } },
          { url: 'https://{env}.example.com', variables: { env: { default: 'staging', enum: ['dev', 'prod'] } } },
        ],
        components: {
          securitySchemes: {
            bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
            shared: { $ref: '#/components/securitySchemes/bearer' },
          },
        },
      },
    })

    expect(node.meta.servers).toEqual([
      { url: 'https://api.example.com', description: 'Main', variables: { env: { default: 'api' } } },
      { url: 'https://{env}.example.com', variables: { env: { default: 'staging', enum: ['dev', 'prod'] } } },
    ])
    expect(node.meta.auth).toEqual([
      { name: 'bearer', credential: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      { name: 'shared', credential: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    ])
  })

  it('leaves variables off a server that declares none', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: { ...minimalSpec, servers: [{ url: '/api' }, { url: '/v1', variables: {} }] },
    })

    expect(node.meta.servers).toEqual([{ url: '/api' }, { url: '/v1' }])
    expect(node.meta.servers?.[0]).not.toHaveProperty('variables')
  })

  it('writes numeric server variable values as strings', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        ...minimalSpec,
        servers: [{ url: 'https://api.example.com:{port}', variables: { port: { default: 8443, enum: [8443, 443], description: 'Port' } } }],
      },
    })

    expect(node.meta.servers).toEqual([
      { url: 'https://api.example.com:8443', variables: { port: { default: '8443', enum: ['8443', '443'], description: 'Port' } } },
    ])
  })

  it('keeps a server whose variable has no fields', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: { ...minimalSpec, servers: [{ url: 'https://{env}.example.com', variables: { env: null } }] },
    })

    expect(node.meta.servers).toEqual([{ url: 'https://{env}.example.com', variables: { env: {} } }])
  })

  it('puts operation servers, else path item servers, on the operation node', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        ...minimalSpec,
        servers: [{ url: 'https://api.example.com' }],
        paths: {
          '/files': {
            servers: [{ url: 'https://{region}.files.example.com', variables: { region: { default: 'eu' } } }, { description: 'No url' }],
            get: { operationId: 'listFiles', responses: { '200': { description: 'ok' } } },
            post: { operationId: 'uploadFile', servers: [{ url: 'https://upload.example.com' }], responses: { '200': { description: 'ok' } } },
            put: { operationId: 'replaceFile', servers: [], responses: { '200': { description: 'ok' } } },
          },
          '/pets': minimalSpec.paths['/pets'],
        },
      },
    })
    const [listFiles, uploadFile, replaceFile, listPets] = node.operations

    expect(listFiles?.servers).toEqual([{ url: 'https://eu.files.example.com', variables: { region: { default: 'eu' } } }])
    expect(uploadFile?.servers).toEqual([{ url: 'https://upload.example.com' }])
    expect(replaceFile?.servers).toEqual(listFiles?.servers)
    expect(listPets).not.toHaveProperty('servers')
  })

  it('lists the servers and security schemes of a Swagger 2.0 document', async () => {
    const adapter = adapterOas({ validate: false })
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        swagger: '2.0',
        info: { title: 'Legacy', version: '1' },
        host: 'api.example.com',
        basePath: '/v2',
        schemes: ['https'],
        securityDefinitions: { api_key: { type: 'apiKey', in: 'header', name: 'X-API-Key' } },
        paths: {},
      },
    })

    expect(node.meta.servers).toEqual([{ url: 'https://api.example.com/v2' }])
    expect(node.meta.auth).toEqual([{ name: 'api_key', credential: { type: 'apiKey', in: 'header', name: 'X-API-Key' } }])
  })
})

describe('adapterOas pathParamsCasing', () => {
  const spec = {
    openapi: '3.0.0',
    info: { title: 'Pets', version: '1.0.0' },
    paths: {
      '/stores/{store-id}/pets/{pet-id}': {
        parameters: [{ name: 'store-id', in: 'path', required: true, schema: { type: 'string' } }],
        get: {
          operationId: 'getPet',
          parameters: [
            { name: 'pet-id', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'page-size', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  } as const

  it('keeps the spec names by default', async () => {
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: spec })

    expect(node.operations[0]?.path).toBe('/stores/{store-id}/pets/{pet-id}')
    expect(node.operations[0]?.parameters.map((param) => param.name)).toStrictEqual(['store-id', 'pet-id', 'page-size'])
  })

  it('camelCases path parameters and placeholders only', async () => {
    const { node } = await adapterOas({ validate: false, pathParamsCasing: 'camelcase' }).parse({ type: 'data', data: spec })

    expect(node.operations[0]?.path).toBe('/stores/{storeId}/pets/{petId}')
    expect(node.operations[0]?.parameters.map((param) => param.name)).toStrictEqual(['storeId', 'petId', 'page-size'])
  })

  it('camelCases snake_case path parameters too', async () => {
    const snakeSpec = {
      ...spec,
      paths: {
        '/pets/{pet_id}': {
          get: {
            parameters: [{ name: 'pet_id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    } as const
    const { node } = await adapterOas({ validate: false, pathParamsCasing: 'camelcase' }).parse({ type: 'data', data: snakeSpec })

    expect(node.operations[0]?.path).toBe('/pets/{petId}')
    expect(node.operations[0]?.parameters[0]?.name).toBe('petId')
  })

  it('keeps the spec names of an operation with a matrix path parameter, whose name is sent', async () => {
    const matrixSpec = {
      ...spec,
      paths: {
        '/groups/{group-id}': {
          get: {
            parameters: [{ name: 'group-id', in: 'path', required: true, style: 'matrix', schema: { type: 'string' } }],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    } as const
    const { node } = await adapterOas({ validate: false, pathParamsCasing: 'camelcase' }).parse({ type: 'data', data: matrixSpec })

    expect(node.operations[0]?.path).toBe('/groups/{group-id}')
    expect(node.operations[0]?.parameters[0]?.name).toBe('group-id')
  })
})

describe('adapterOas options', () => {
  const discriminatedSpec = {
    openapi: '3.0.0',
    info: { title: 'Pets', version: '1.0.0' },
    paths: {},
    components: {
      schemas: {
        Pet: {
          oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }],
          discriminator: { propertyName: 'petType', mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' } },
        },
        Cat: { type: 'object', required: ['petType'], properties: { petType: { type: 'string' }, name: { type: 'string' } } },
        Dog: { type: 'object', properties: { bark: { type: 'boolean' } } },
      },
    },
  } as const

  it('pins the discriminator property to its mapping key on each child for discriminator: propagate', async () => {
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: discriminatedSpec })

    const cat = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Cat')!,
      'object',
    )
    const dog = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Dog')!,
      'object',
    )

    // An existing property is replaced in place, a missing one is appended.
    expect(cat?.properties.map((property) => property.name)).toStrictEqual(['petType', 'name'])
    expect(cat?.properties[0]).toMatchObject({ name: 'petType', required: true, schema: { type: 'enum', enumValues: ['cat'] } })
    expect(dog?.properties.map((property) => property.name)).toStrictEqual(['bark', 'petType'])
    expect(dog?.properties[1]).toMatchObject({ name: 'petType', required: true, schema: { type: 'enum', enumValues: ['dog'] } })
  })

  it('patches a child renamed by a name collision for discriminator: propagate', async () => {
    const spec = {
      ...discriminatedSpec,
      components: {
        ...discriminatedSpec.components,
        responses: { Cat: { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'integer' } } } } } } },
      },
    }
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: spec })
    const cat = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'CatSchema'),
      'object',
    )

    expect(cat?.properties[0]).toMatchObject({ name: 'petType', required: true, schema: { type: 'enum', enumValues: ['cat'] } })
  })

  const aliasChildSpec = {
    ...minimalSpec,
    components: {
      schemas: {
        Union: {
          oneOf: [{ $ref: '#/components/schemas/IntermediaryOne' }, { $ref: '#/components/schemas/IntermediaryTwo' }],
          discriminator: {
            propertyName: 'type',
            mapping: { one: '#/components/schemas/IntermediaryOne', two: '#/components/schemas/IntermediaryTwo' },
          },
        },
        IntermediaryOne: { allOf: [{ $ref: '#/components/schemas/Target' }, { required: ['value'] }] },
        IntermediaryTwo: { allOf: [{ $ref: '#/components/schemas/Target' }] },
        Unused: { allOf: [{ $ref: '#/components/schemas/Target' }] },
        Target: { type: 'object', properties: { value: { type: 'string' } } },
      },
    },
  }

  it('pins the discriminator on a child that is a single-member allOf alias for discriminator: propagate', async () => {
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: aliasChildSpec })
    const byName = (name: string) => node.schemas.find((schema) => schema.name === name)

    const one = ast.schema.narrow(byName('IntermediaryOne'), 'intersection')
    const two = ast.schema.narrow(byName('IntermediaryTwo'), 'intersection')

    expect(one?.members?.at(-1)).toMatchObject({ type: 'object', properties: [{ name: 'type', schema: { type: 'enum', enumValues: ['one'] } }] })
    expect(two?.members).toMatchObject([
      { type: 'ref', name: 'Target', ref: '#/components/schemas/Target' },
      { type: 'object', properties: [{ name: 'type', required: true, schema: { type: 'enum', enumValues: ['two'] } }] },
    ])
    // The shared target and an alias that no union maps to stay as they are.
    expect(ast.schema.narrow(byName('Target'), 'object')?.properties.map((property) => property.name)).toStrictEqual(['value'])
    expect(byName('Unused')?.type).toBe('ref')
  })

  it('merges the values of every union that maps to the same single-member allOf alias for discriminator: propagate', async () => {
    const spec = {
      ...aliasChildSpec,
      components: {
        schemas: {
          ...aliasChildSpec.components.schemas,
          Other: {
            oneOf: [{ $ref: '#/components/schemas/IntermediaryTwo' }],
            discriminator: { propertyName: 'type', mapping: { second: '#/components/schemas/IntermediaryTwo' } },
          },
        },
      },
    }
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: spec })
    const two = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'IntermediaryTwo'),
      'intersection',
    )

    expect(two?.members).toHaveLength(2)
    expect(two?.members?.at(-1)).toMatchObject({ properties: [{ name: 'type', schema: { enumValues: expect.arrayContaining(['two', 'second']) } }] })
  })

  it('keeps a single-member allOf alias child as a ref for discriminator: preserve', async () => {
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: aliasChildSpec })

    expect(node.schemas.find((schema) => schema.name === 'IntermediaryTwo')).toMatchObject({ type: 'ref', ref: '#/components/schemas/Target' })
  })

  it.each([
    { discriminator: 'preserve', outcome: 'keeps', members: ['ref', 'intersection'] },
    { discriminator: 'propagate', outcome: 'narrows', members: ['intersection', 'intersection'] },
  ] as const)('$outcome a child that pins its mapped value at the union for discriminator: $discriminator', async ({ discriminator, members }) => {
    const spec = {
      ...discriminatedSpec,
      components: {
        schemas: {
          ...discriminatedSpec.components.schemas,
          Cat: { type: 'object', required: ['petType'], properties: { petType: { $ref: '#/components/schemas/CatType' } } },
          CatType: { type: 'string', enum: ['cat'] },
        },
      },
    }
    const { node } = await adapterOas({ validate: false, discriminator }).parse({ type: 'data', data: spec })
    const pet = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Pet'),
      'union',
    )

    expect(pet?.members?.map((member) => member.type)).toStrictEqual(members)
  })

  const nestedUnion = {
    oneOf: [{ $ref: '#/components/schemas/TargetOne' }, { $ref: '#/components/schemas/TargetTwo' }],
    discriminator: {
      propertyName: 'type',
      mapping: { one: '#/components/schemas/TargetOne', two: '#/components/schemas/TargetTwo' },
    },
  }
  const targets = {
    TargetOne: { type: 'object', properties: { keyOne: { type: 'string' } } },
    TargetTwo: { type: 'object', properties: { keyTwo: { type: 'string' } } },
  }

  it.each([
    { title: 'an object property', parent: { NestedObject: { type: 'object', properties: { test: nestedUnion } } } },
    { title: 'array items', parent: { NestedArray: { type: 'array', items: nestedUnion } } },
    {
      title: 'a deeply nested property',
      parent: { Deep: { type: 'object', properties: { list: { type: 'array', items: { type: 'object', properties: { test: nestedUnion } } } } } },
    },
  ])('pins the discriminator on each child of a union declared on $title for discriminator: propagate', async ({ parent }) => {
    const spec = { ...minimalSpec, components: { schemas: { ...parent, ...targets } } }
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: spec })

    const one = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'TargetOne'),
      'object',
    )
    const two = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'TargetTwo'),
      'object',
    )

    expect(one?.properties.at(-1)).toMatchObject({ name: 'type', required: true, schema: { type: 'enum', enumValues: ['one'] } })
    expect(two?.properties.at(-1)).toMatchObject({ name: 'type', required: true, schema: { type: 'enum', enumValues: ['two'] } })
  })

  it('merges mapping values from a top-level and a nested discriminator on the same child', async () => {
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          NestedObject: { type: 'object', properties: { test: nestedUnion } },
          Root: { ...nestedUnion, discriminator: { propertyName: 'type', mapping: { first: '#/components/schemas/TargetOne' } } },
          ...targets,
        },
      },
    }
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: spec })
    const one = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'TargetOne'),
      'object',
    )

    expect(one?.properties.at(-1)?.schema).toMatchObject({ type: 'enum', enumValues: expect.arrayContaining(['one', 'first']) })
  })

  it('pins one discriminant per property name when unions on different properties target the same child', async () => {
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          NestedObject: { type: 'object', properties: { test: nestedUnion } },
          Root: { ...nestedUnion, discriminator: { propertyName: 'kind', mapping: { first: '#/components/schemas/TargetOne' } } },
          ...targets,
        },
      },
    }
    const { node } = await adapterOas({ validate: false, discriminator: 'propagate' }).parse({ type: 'data', data: spec })
    const one = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'TargetOne'),
      'object',
    )

    expect(one?.properties.find((property) => property.name === 'type')?.schema).toMatchObject({ type: 'enum', enumValues: ['one'] })
    expect(one?.properties.find((property) => property.name === 'kind')?.schema).toMatchObject({ type: 'enum', enumValues: ['first'] })
  })

  it('leaves children of a nested discriminated union unchanged for discriminator: preserve', async () => {
    const spec = { ...minimalSpec, components: { schemas: { NestedObject: { type: 'object', properties: { test: nestedUnion } }, ...targets } } }
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: spec })
    const one = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'TargetOne'),
      'object',
    )

    expect(one?.properties.map((property) => property.name)).toStrictEqual(['keyOne'])
  })

  it.each([{ type: 'integer', keys: ['1', '2'], expected: [[1], [2]] }])(
    'coerces mapping keys to the discriminator property type $type $keys',
    async ({ type, keys, expected }) => {
      const child = () => ({ type: 'object', required: ['kind'], properties: { kind: { type } } })
      const { node } = await adapterOas({ validate: false }).parse({
        type: 'data',
        data: {
          openapi: '3.1.0',
          info: { title: 'r', version: '1' },
          paths: {},
          components: {
            schemas: {
              Parent: {
                oneOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }],
                discriminator: { propertyName: 'kind', mapping: { [keys[0]!]: '#/components/schemas/A', [keys[1]!]: '#/components/schemas/B' } },
              },
              A: child(),
              B: child(),
            },
          },
        },
      })

      const union = ast.schema.narrow(
        node.schemas.find((schema) => schema.name === 'Parent')!,
        'union',
      )
      const values = union?.members?.map((member) => {
        const discriminant = ast.schema.narrow(ast.schema.narrow(member, 'intersection')!.members![1]!, 'object')
        return ast.schema.narrow(discriminant!.properties[0]!.schema, 'enum')?.enumValues
      })

      expect(values).toStrictEqual(expected)
    },
  )

  it('coerces mapping keys when the discriminator property is a $ref', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Kind: { type: 'integer' },
            Parent: {
              type: 'object',
              properties: { kind: { $ref: '#/components/schemas/Kind' } },
              discriminator: { propertyName: 'kind', mapping: { '1': '#/components/schemas/A', '2': '#/components/schemas/B' } },
            },
            A: { type: 'object', properties: { kind: { type: 'integer' } } },
            B: { type: 'object', properties: { kind: { type: 'integer' } } },
          },
        },
      },
    })

    const parent = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Parent')!,
      'object',
    )

    expect(ast.schema.narrow(parent!.properties[0]!.schema, 'enum')?.enumValues).toStrictEqual([1, 2])
  })

  it('coerces mapping keys when the shared discriminator property is a $ref', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Kind: { type: 'integer' },
            Parent: {
              oneOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }],
              properties: { kind: { $ref: '#/components/schemas/Kind' } },
              discriminator: { propertyName: 'kind', mapping: { '1': '#/components/schemas/A', '2': '#/components/schemas/B' } },
            },
            A: { type: 'object', properties: { name: { type: 'string' } } },
            B: { type: 'object', properties: { name: { type: 'string' } } },
          },
        },
      },
    })

    const parent = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Parent')!,
      'intersection',
    )
    const union = ast.schema.narrow(parent!.members![0]!, 'union')
    const values = union?.members?.map((member) => {
      const discriminant = ast.schema.narrow(ast.schema.narrow(member, 'intersection')!.members![1]!, 'object')
      return ast.schema.narrow(discriminant!.properties[0]!.schema, 'enum')?.enumValues
    })

    expect(values).toStrictEqual([[1], [2]])
  })

  it.each([
    { title: 'a nullable type array', member: { type: 'object', properties: { kind: { type: ['integer', 'null'] } } } },
    { title: 'an allOf member', member: { allOf: [{ type: 'object', properties: { kind: { type: 'integer' } } }] } },
    { title: 'a $ref inside allOf', member: { allOf: [{ $ref: '#/components/schemas/Base' }] } },
  ])('coerces mapping keys when the member declares the discriminator through $title', async ({ member }) => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Base: { type: 'object', properties: { kind: { type: 'integer' } } },
            Parent: {
              oneOf: [{ $ref: '#/components/schemas/A' }, { $ref: '#/components/schemas/B' }],
              discriminator: { propertyName: 'kind', mapping: { '1': '#/components/schemas/A', '2': '#/components/schemas/B' } },
            },
            A: member,
            B: member,
          },
        },
      },
    })

    const union = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Parent')!,
      'union',
    )
    const values = union?.members?.map((member) => {
      const discriminant = ast.schema.narrow(ast.schema.narrow(member, 'intersection')!.members!.at(-1)!, 'object')
      return ast.schema.narrow(discriminant!.properties[0]!.schema, 'enum')?.enumValues
    })

    expect(values).toStrictEqual([[1], [2]])
  })

  it.each([
    { openapi: '3.1.0', fooValues: ['FooBar', 'BarQux', 'FooBaz', 'Foo'], barValues: ['string', ['FooBar', 'BarQux']] },
    { openapi: '3.0.3', fooValues: ['FooBar', 'BarQux', 'FooBaz'], barValues: ['string'] },
  ])('keeps a nested discriminator in an allOf child from collapsing to never in OpenAPI $openapi', async ({ openapi, fooValues: expectedFoo, barValues }) => {
    const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi,
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Foo: {
              type: 'object',
              required: ['$type'],
              properties: { $type: { type: 'string' } },
              discriminator: { propertyName: '$type', mapping: { FooBar: '#/components/schemas/Bar', FooBaz: '#/components/schemas/Baz' } },
            },
            Bar: {
              allOf: [
                ref('Foo'),
                {
                  type: 'object',
                  required: ['$type'],
                  properties: { $type: { type: 'string' }, bar: { type: 'string' } },
                  discriminator: { propertyName: '$type', mapping: { BarQux: '#/components/schemas/Qux' } },
                },
              ],
            },
            Baz: { allOf: [ref('Foo'), { type: 'object', properties: { baz: { type: 'string' } } }] },
            Qux: { allOf: [ref('Bar'), { type: 'object', properties: { qux: { type: 'string' } } }] },
          },
        },
      },
    })

    const typeValues = (name: string) =>
      ast.schema
        .narrow(
          node.schemas.find((schema) => schema.name === name)!,
          'intersection',
        )
        ?.members?.flatMap((member) => ast.schema.narrow(member, 'object')?.properties ?? [])
        .filter((property) => property.name === '$type')
        .map((property) => ast.schema.narrow(property.schema, 'enum')?.enumValues ?? property.schema.type)

    const foo = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Foo')!,
      'object',
    )
    const fooValues = ast.schema.narrow(foo!.properties[0]!.schema, 'enum')?.enumValues

    expect(fooValues).toStrictEqual(expectedFoo)
    expect(typeValues('Bar')).toStrictEqual(barValues)
    expect(typeValues('Qux')).toStrictEqual([['BarQux']])
  })

  it('keeps a nested discriminator in a child of a oneOf parent from collapsing to never', async () => {
    const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Foo: {
              oneOf: [ref('Bar'), ref('Baz')],
              discriminator: { propertyName: '$type', mapping: { FooBar: '#/components/schemas/Bar', FooBaz: '#/components/schemas/Baz' } },
            },
            Bar: {
              allOf: [
                ref('Foo'),
                {
                  type: 'object',
                  properties: { $type: { type: 'string' } },
                  discriminator: { propertyName: '$type', mapping: { BarQux: '#/components/schemas/Qux' } },
                },
              ],
            },
            Baz: { allOf: [ref('Foo'), { type: 'object', properties: { baz: { type: 'string' } } }] },
            Qux: { type: 'object', properties: { qux: { type: 'string' } } },
          },
        },
      },
    })

    const members = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Bar')!,
      'intersection',
    )?.members
    const values = members
      ?.flatMap((member) => ast.schema.narrow(member, 'object')?.properties ?? [])
      .map((property) => ast.schema.narrow(property.schema, 'enum')?.enumValues ?? property.schema.type)

    expect(values).toStrictEqual(['string', ['FooBar']])
  })

  it('names a ref to a component whose key holds ~ and / after the component itself', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.0.3',
        info: { title: 't', version: '1' },
        paths: {},
        components: {
          schemas: {
            Tilde: { type: 'object', properties: { t: { $ref: '#/components/schemas/a~1b~0c' } } },
            'a/b~c': { type: 'string' },
          },
        },
      },
    })

    const tilde = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Tilde')!,
      'object',
    )
    const ref = ast.schema.narrow(tilde!.properties[0]!.schema, 'ref')

    expect([ref?.name, ref?.schema?.type]).toStrictEqual(['a/b~c', 'string'])
    expect(node.schemas.map((schema) => schema.name)).toContain('a/b~c')
  })

  it('resolves a $ref cycle between aliases, or an alias to itself, to unknown instead of a self-referencing type', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Baz: { $ref: '#/components/schemas/Qux' },
            Qux: { description: 'circular', $ref: '#/components/schemas/Baz' },
            Pet: { type: 'object', properties: { id: { type: 'string' } } },
            Dog: { $ref: '#/components/schemas/Pet' },
            Self: { $ref: '#/components/schemas/Self' },
          },
        },
      },
    })

    expect(Object.fromEntries(node.schemas.map((schema) => [schema.name, schema.type]))).toStrictEqual({
      Baz: 'unknown',
      Qux: 'unknown',
      Self: 'unknown',
      Pet: 'object',
      Dog: 'object',
    })
  })

  it('applies the keywords next to a component $ref together with its target', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Base: { type: 'object', description: 'base', properties: { a: { type: 'string' }, b: { type: 'string' } }, dependentRequired: { a: ['b'] } },
            Plain: { $ref: '#/components/schemas/Base' },
            Described: { $ref: '#/components/schemas/Base', description: 'own', deprecated: true },
            Conditional: { $ref: '#/components/schemas/Base', if: { required: ['a'] }, then: { required: ['c'] } },
            Outer: { $ref: '#/components/schemas/Conditional' },
            Chained: { $ref: '#/components/schemas/Plain', dependentRequired: { b: ['a'] } },
            Required: { $ref: '#/components/schemas/Base', required: ['a'] },
            Extended: { $ref: '#/components/schemas/Base', properties: { c: { type: 'number' } } },
            Repeated: { $ref: '#/components/schemas/Base', dependentRequired: { a: ['b'] } },
            Merged: { $ref: '#/components/schemas/Base', allOf: [{ type: 'object', properties: { d: { type: 'boolean' } } }] },
            Flat: { description: 'flat', dependentRequired: { a: ['b'] } },
            FlatAlias: { $ref: '#/components/schemas/Flat', dependentRequired: { b: ['a'] } },
          },
        },
      },
    })

    const find = (name: string) => node.schemas.find((schema) => schema.name === name)!
    const conditionKeys = (name: string) =>
      find(name).conditionals?.map((entry) =>
        [entry.if, entry.then].map((branch) => ast.schema.narrow(branch, 'object')?.properties.map((property) => property.name)),
      )
    const memberProperties = (name: string) =>
      ast.schema
        .narrow(find(name), 'intersection')
        ?.members?.map((member) => ast.schema.narrow(member, 'object')?.properties.map((property) => [property.name, property.required]))

    expect(find('Plain')).toMatchObject({ type: 'object', description: 'base' })
    expect(find('Described')).toMatchObject({ type: 'object', description: 'own', deprecated: true })
    expect(conditionKeys('Described')).toStrictEqual([[['a'], ['b']]])
    expect(conditionKeys('Conditional')).toStrictEqual([
      [['a'], ['b']],
      [['a'], ['c']],
    ])
    expect(conditionKeys('Outer')).toStrictEqual(conditionKeys('Conditional'))
    expect(conditionKeys('Chained')).toStrictEqual([
      [['a'], ['b']],
      [['b'], ['a']],
    ])
    expect(memberProperties('Required')).toStrictEqual([
      [
        ['a', false],
        ['b', false],
      ],
      [['a', true]],
    ])
    expect(memberProperties('Extended')).toStrictEqual([
      [
        ['a', false],
        ['b', false],
      ],
      [['c', false]],
    ])
    expect(conditionKeys('Repeated')).toStrictEqual([[['a'], ['b']]])
    expect(conditionKeys('FlatAlias')).toStrictEqual([
      [['b'], ['a']],
      [['a'], ['b']],
    ])
    expect(memberProperties('Merged')).toStrictEqual([
      [['d', false]],
      [
        ['a', false],
        ['b', false],
      ],
    ])
    expect(conditionKeys('Base')).toStrictEqual([[['a'], ['b']]])
  })

  it('leaves the enums inside conditionals inline when enums are promoted to the root', async () => {
    const condition = (value: string, field: string) => ({
      if: { properties: { status: { type: 'string', enum: [value] } }, required: ['status'] },
      then: { required: [field] },
    })
    const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Pet: { type: 'object', properties: { status: { type: 'string' } }, ...condition('sold', 'soldAt') },
            Order: { type: 'object', properties: { status: { type: 'string' } }, ...condition('shipped', 'shippedAt') },
          },
        },
      },
    })

    const statusIn = (name: string) =>
      ast.schema
        .narrow(node.schemas.find((schema) => schema.name === name)?.conditionals?.[0]?.if, 'object')
        ?.properties.find((property) => property.name === 'status')?.schema

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['Pet', 'Order'])
    expect(statusIn('Pet')).toMatchObject({ type: 'enum', enumValues: ['sold'] })
    expect(statusIn('Order')).toMatchObject({ type: 'enum', enumValues: ['shipped'] })
  })

  it('keeps the conditionals of an allOf member in the schema a ref resolves to', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Animal: { type: 'object', properties: { id: { type: 'string' } } },
            Cat: {
              allOf: [
                { $ref: '#/components/schemas/Animal' },
                { type: 'object', properties: { note: { type: 'string' }, result: { type: 'string' } } },
                { type: 'object', if: { required: ['result'], properties: { result: { const: 'ESCALATE' } } }, then: { required: ['note'] } },
              ],
            },
            Pet: { oneOf: [{ $ref: '#/components/schemas/Cat' }] },
          },
        },
      },
    })

    const pet = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Pet'),
      'union',
    )!
    const cat = ast.schema.narrow(ast.ref.getSchema(pet.members![0]!), 'intersection')

    const merged = ast.schema.narrow(cat?.members?.[1], 'object')

    expect(merged?.properties.map((property) => property.name)).toStrictEqual(['note', 'result'])
    expect(merged?.conditionals).toMatchObject([
      { if: { properties: [{ name: 'result', required: true }] }, then: { properties: [{ name: 'note', required: true }] } },
    ])
  })

  it('reads the conditionals next to allOf and properties once', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Animal: { type: 'object', properties: { id: { type: 'string' } } },
            Cat: {
              allOf: [{ $ref: '#/components/schemas/Animal' }],
              properties: { note: { type: 'string' }, result: { type: 'string' } },
              if: { required: ['result'] },
              then: { required: ['note'] },
            },
          },
        },
      },
    })

    const cat = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Cat'),
      'intersection',
    )

    expect(cat?.conditionals).toHaveLength(1)
    expect(cat?.members?.flatMap((member) => member.conditionals ?? [])).toStrictEqual([])
  })

  it('preserves separate alias and target conditional pairs and their used refs', async () => {
    const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
    const target = { type: 'number', description: 'target', if: ref('TargetIf'), then: ref('TargetThen') }
    const alias = { ...ref('Target'), type: 'string', description: 'alias', if: ref('AliasIf'), then: ref('AliasThen') }
    const document = {
      openapi: '3.1.0',
      info: { title: 'review', version: '1' },
      paths: {
        '/test': { get: { operationId: 'test', responses: { '200': { description: 'ok', content: { 'application/json': { schema: ref('Alias') } } } } } },
      },
      components: {
        schemas: {
          Alias: alias,
          Target: target,
          ...Object.fromEntries(
            ['TargetIf', 'TargetThen', 'AliasIf', 'AliasThen', 'Unused'].map((name) => [name, { type: 'object', properties: { [name]: { type: 'string' } } }]),
          ),
        },
      },
    }
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: document })
    const parsed = node.schemas.find((schema) => schema.name === 'Alias')!
    expect(parsed).toMatchObject({ type: 'string', description: 'alias' })
    expect(parsed.conditionals?.map((pair) => [ast.ref.getName(pair.if), ast.ref.getName(pair.then)])).toStrictEqual([
      ['AliasIf', 'AliasThen'],
      ['TargetIf', 'TargetThen'],
    ])
    expect([...ast.graph.getUsedNames(node.operations, node.schemas)].sort()).toStrictEqual(['Alias', 'AliasIf', 'AliasThen', 'TargetIf', 'TargetThen'])
  })

  it('keeps a single-member allOf around a union ref as a ref instead of treating it as a cycle', async () => {
    const { node } = await adapterOas({ validate: false }).parse({
      type: 'data',
      data: {
        openapi: '3.0.3',
        info: { title: 'r', version: '1' },
        paths: {},
        components: {
          schemas: {
            Pet: { oneOf: [{ type: 'string' }, { type: 'number' }] },
            Wrapped: { allOf: [{ $ref: '#/components/schemas/Pet' }] },
          },
        },
      },
    })

    expect(node.schemas.find((schema) => schema.name === 'Wrapped')?.type).toBe('ref')
  })

  it('lifts inline enums to named root schemas and refs them for enums: root', async () => {
    const spec = {
      openapi: '3.0.0',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {
        '/pets': {
          get: {
            operationId: 'listPets',
            parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['available', 'sold'] } }],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
      components: {
        schemas: {
          Pet: { type: 'object', properties: { status: { type: 'string', enum: ['available', 'sold'] } } },
        },
      },
    } as const

    const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({ type: 'data', data: spec })

    expect(node.schemas.map((schema) => schema.name)).toStrictEqual(['PetStatusEnum', 'ListPetsStatusEnum', 'Pet'])
    expect(node.schemas[0]).toMatchObject({ type: 'enum', name: 'PetStatusEnum', enumValues: ['available', 'sold'] })

    const pet = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Pet')!,
      'object',
    )
    expect(pet?.properties[0]?.schema).toMatchObject({ type: 'ref', name: 'PetStatusEnum', ref: '#/components/schemas/PetStatusEnum' })

    const status = node.operations[0]?.parameters.find((parameter) => parameter.name === 'status')
    expect(status?.schema).toMatchObject({ type: 'ref', name: 'ListPetsStatusEnum', ref: '#/components/schemas/ListPetsStatusEnum' })
  })

  it.each(['root', 'inline'] as const)("types the required discriminator of each member with that member's own enum for enums: %s", async (enums) => {
    const child = (value: string) => ({
      oneOf: [{ $ref: '#/components/schemas/Vehicle' }],
      properties: { type: { type: 'string', enum: [value] } },
    })
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          Vehicle: { type: 'object', properties: { type: { type: 'string' } } },
          Sedan: child('Sedan'),
          SUV: child('SUV'),
          Car: {
            oneOf: [{ $ref: '#/components/schemas/Sedan' }, { $ref: '#/components/schemas/SUV' }],
            discriminator: { propertyName: 'type', mapping: { Sedan: '#/components/schemas/Sedan', SUV: '#/components/schemas/SUV' } },
          },
        },
      },
    }
    const { node } = await adapterOas({ validate: false, enums }).parse({ type: 'data', data: spec })
    const car = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Car'),
      'union',
    )
    const discriminants = car?.members?.map((member) => ast.schema.narrow(ast.schema.narrow(member, 'intersection')?.members?.at(-1), 'object')?.properties[0])

    expect(node.schemas.map((schema) => schema.name)).not.toContain('TypeEnum')
    if (enums === 'root') {
      expect(node.schemas.filter((schema) => schema.name?.endsWith('TypeEnum'))).toMatchObject([
        { name: 'SedanTypeEnum', enumValues: ['Sedan'] },
        { name: 'SUVTypeEnum', enumValues: ['SUV'] },
      ])
    }
    expect(discriminants).toMatchObject(
      enums === 'root'
        ? [
            { name: 'type', required: true, schema: { type: 'ref', name: 'SedanTypeEnum' } },
            { name: 'type', required: true, schema: { type: 'ref', name: 'SUVTypeEnum' } },
          ]
        : [
            { name: 'type', required: true, schema: { type: 'enum', name: 'SedanTypeEnum', enumValues: ['Sedan'] } },
            { name: 'type', required: true, schema: { type: 'enum', name: 'SUVTypeEnum', enumValues: ['SUV'] } },
          ],
    )
  })

  it('keeps a member whole when a base it includes already requires the discriminator', async () => {
    const child = (value: string) => ({
      oneOf: [{ $ref: '#/components/schemas/Vehicle' }],
      properties: { type: { type: 'string', enum: [value] } },
    })
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          Vehicle: { type: 'object', required: ['type'], properties: { type: { type: 'string' } } },
          Sedan: child('Sedan'),
          SUV: child('SUV'),
          Car: {
            oneOf: [{ $ref: '#/components/schemas/Sedan' }, { $ref: '#/components/schemas/SUV' }],
            discriminator: { propertyName: 'type', mapping: { Sedan: '#/components/schemas/Sedan', SUV: '#/components/schemas/SUV' } },
          },
        },
      },
    }
    const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({ type: 'data', data: spec })
    const car = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Car'),
      'union',
    )

    expect(car?.members).toMatchObject([
      { type: 'ref', name: 'Sedan' },
      { type: 'ref', name: 'SUV' },
    ])
  })

  it('types the required discriminator of a renamed member with its own enum', async () => {
    const child = (value: string) => ({
      oneOf: [{ $ref: '#/components/schemas/Vehicle' }],
      properties: { type: { type: 'string', enum: [value] } },
    })
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          Vehicle: { type: 'object', properties: { type: { type: 'string' } } },
          Sedan: child('Sedan'),
          sedan: child('sedan'),
          Car: {
            oneOf: [{ $ref: '#/components/schemas/Sedan' }, { $ref: '#/components/schemas/sedan' }],
            discriminator: { propertyName: 'type', mapping: { Sedan: '#/components/schemas/Sedan', sedan: '#/components/schemas/sedan' } },
          },
        },
      },
    }
    const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({ type: 'data', data: spec })
    const car = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Car'),
      'union',
    )
    const discriminants = car?.members?.map((member) => ast.schema.narrow(ast.schema.narrow(member, 'intersection')?.members?.at(-1), 'object')?.properties[0])

    expect(node.schemas.filter((schema) => schema.name?.endsWith('TypeEnum'))).toMatchObject([
      { name: 'SedanTypeEnum', enumValues: ['Sedan'] },
      { name: 'Sedan2TypeEnum', enumValues: ['sedan'] },
    ])
    expect(discriminants).toMatchObject([{ schema: { type: 'ref', name: 'SedanTypeEnum' } }, { schema: { type: 'ref', name: 'Sedan2TypeEnum' } }])
  })

  it('stops at a member that includes the union it belongs to', async () => {
    const names = ['Equal', 'And']
    const filter = {
      oneOf: names.map((name) => ({ $ref: `#/components/schemas/${name}` })),
      discriminator: { propertyName: 'type', mapping: Object.fromEntries(names.map((name) => [name.toLowerCase(), `#/components/schemas/${name}`])) },
    }
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          Equal: { type: 'object', properties: { type: { type: 'string', const: 'equal' }, field: { type: 'string' } } },
          And: { type: 'object', properties: { type: { type: 'string', const: 'and' }, matches: { type: 'array', items: filter } } },
          Filter: filter,
        },
      },
    }
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: spec })
    const members = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Filter'),
      'union',
    )?.members

    expect(members?.map((member) => ast.schema.findProperties({ node: member, propertyName: 'type' }).at(-1))).toMatchObject([
      { required: true, schema: { type: 'enum', enumValues: ['equal'] } },
      { required: true, schema: { type: 'enum', enumValues: ['and'] } },
    ])
  })

  it('names an enum declared next to allOf after its schema', async () => {
    const child = (value: string) => ({
      allOf: [{ $ref: '#/components/schemas/Vehicle' }],
      properties: { type: { type: 'string', enum: [value] } },
    })
    const spec = {
      ...minimalSpec,
      components: {
        schemas: {
          Vehicle: { type: 'object', properties: { type: { type: 'string' } }, required: ['type'] },
          Sedan: child('Sedan'),
          SUV: child('SUV'),
        },
      },
    }
    const { node } = await adapterOas({ validate: false, enums: 'root' }).parse({ type: 'data', data: spec })
    const typeOf = (name: string) =>
      ast.schema.findProperties({ node: node.schemas.find((schema) => schema.name === name)!, propertyName: 'type' }).at(-1)?.schema

    expect(node.schemas.filter((schema) => schema.name?.endsWith('TypeEnum'))).toMatchObject([
      { name: 'SedanTypeEnum', enumValues: ['Sedan'] },
      { name: 'SUVTypeEnum', enumValues: ['SUV'] },
    ])
    expect([typeOf('Sedan'), typeOf('SUV')]).toMatchObject([
      { type: 'ref', name: 'SedanTypeEnum' },
      { type: 'ref', name: 'SUVTypeEnum' },
    ])
  })

  it('applies enumSuffix to an inline enum on a parameter', async () => {
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {
        '/pets': {
          get: {
            operationId: 'getPets',
            parameters: [{ name: 'state', in: 'query', schema: { type: 'string', enum: ['open', 'closed'] } }],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
      components: {
        schemas: {
          Pet: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'closed'] } } },
        },
      },
    } as const

    const { node } = await adapterOas({ validate: false, enumSuffix: 'Marker' }).parse({ type: 'data', data: spec })

    const pet = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Pet')!,
      'object',
    )
    expect(pet?.properties[0]?.schema).toMatchObject({ type: 'enum', name: 'PetStateMarker' })

    const state = node.operations[0]?.parameters.find((parameter) => parameter.name === 'state')
    expect(state?.schema).toMatchObject({ type: 'enum', name: 'GetPetsStateMarker' })
  })
})

describe('adapterOas options', () => {
  it('keeps the options it was created with, before defaults', () => {
    expect(adapterOas().options).toStrictEqual({})
    expect(adapterOas({ unknownType: 'any' }).options).toStrictEqual({ unknownType: 'any' })
  })

  it('reports KUBB_INVALID_SPEC only when validate is true', async () => {
    // A response without a `description` fails OpenAPI validation.
    const invalid = { openapi: '3.0.3', info: { title: 'Invalid API', version: '1.0.0' }, paths: { '/pets': { get: { responses: { '200': {} } } } } }
    const invalidSpecWarnings = async (adapter: ReturnType<typeof adapterOas>) => {
      const diagnostics: Array<Diagnostic> = []
      await Diagnostics.scope(
        (diagnostic) => diagnostics.push(diagnostic),
        async () => {
          await adapter.parse({ type: 'data', data: invalid })
          await adapter.settle?.()
        },
      )
      return diagnostics.filter((diagnostic) => diagnostic.code === Diagnostics.code.invalidSpec)
    }

    expect(await invalidSpecWarnings(adapterOas())).toStrictEqual([])
    expect((await invalidSpecWarnings(adapterOas({ validate: true }))).length).toBeGreaterThan(0)
  })
})

describe('adapterOas ref targetName', () => {
  it('stamps schema and operation refs to a collision-renamed schema with the renamed name', async () => {
    const adapter = adapterOas()

    // `Order` exists in both `schemas` and `requestBodies`, so the schema is renamed to `OrderSchema`.
    // A `$ref` to it must resolve to `OrderSchema`, not the bare `Order` (whose file is never emitted).
    const { node } = await adapter.parse({
      type: 'data',
      data: {
        openapi: '3.0.0',
        info: { title: 'test', version: '1.0.0' },
        paths: {
          '/orders/{orderId}': {
            get: {
              operationId: 'getOrder',
              responses: {
                '200': {
                  description: 'ok',
                  content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            Order: { type: 'object', properties: { id: { type: 'string' } } },
            OrderList: { type: 'array', items: { $ref: '#/components/schemas/Order' } },
          },
          requestBodies: {
            Order: { content: { 'application/json': { schema: { type: 'object', properties: { userId: { type: 'string' } } } } } },
          },
        },
      },
    })

    expect(node.schemas.map((schema) => schema.name)).toContain('OrderSchema')

    const orderList = node.schemas.find((schema) => schema.name === 'OrderList')
    const items = ast.schema.narrow(orderList!, 'array')?.items ?? []
    const schemaRef = ast.schema.narrow(items[0]!, 'ref')

    expect(schemaRef?.targetName).toBe('OrderSchema')
    expect(ast.ref.getName(schemaRef)).toBe('OrderSchema')

    const responseRef = ast.schema.narrow(node.operations[0]!.responses[0]!.content![0]!.schema!, 'ref')

    expect(responseRef?.targetName).toBe('OrderSchema')
    expect(ast.ref.getName(responseRef)).toBe('OrderSchema')
  })
})

describe('nullable array with an enum', () => {
  it('keeps the items non-nullable in OpenAPI 3.0', async () => {
    const data = {
      openapi: '3.0.3',
      info: { title: 'Lists', version: '1' },
      paths: {},
      components: { schemas: { Lists: { type: 'array', nullable: true, items: { type: 'string' }, enum: ['a'] } } },
    }
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data })
    const lists = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Lists')!,
      'array',
    )

    expect(lists?.nullable).toBe(true)
    expect(lists?.items?.[0]?.nullable).not.toBe(true)
  })
})

describe('discriminator base type', () => {
  const shapeSpec = (openapi: string, circleAllOf: Array<object> = [{ type: 'object', properties: { radius: { type: 'number' } } }]) => ({
    openapi,
    info: { title: 'Shapes', version: '1' },
    paths: {},
    components: {
      schemas: {
        Base: {
          type: 'object',
          required: ['kind'],
          properties: { kind: { type: 'string' } },
          discriminator: { propertyName: 'kind', mapping: { circle: '#/components/schemas/Circle' } },
        },
        Circle: { allOf: [{ $ref: '#/components/schemas/Base' }, ...circleAllOf] },
      },
    },
  })

  async function parseShapes({
    openapi,
    discriminator,
    circleAllOf,
  }: {
    openapi: string
    discriminator: 'preserve' | 'propagate'
    circleAllOf?: Array<object>
  }) {
    const { node } = await adapterOas({ validate: false, discriminator }).parse({ type: 'data', data: shapeSpec(openapi, circleAllOf) })
    const base = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Base')!,
      'object',
    )
    const circle = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Circle')!,
      'intersection',
    )
    const circleNode = node.schemas.find((schema) => schema.name === 'Circle')!
    const pinned = circle?.members
      ?.flatMap((member) => ast.schema.narrow(member, 'object')?.properties ?? [])
      .filter((property) => property.name === 'kind')
      .map((property) => ast.schema.narrow(property.schema, 'enum')?.enumValues)

    return { values: ast.schema.narrow(base!.properties[0]!.schema, 'enum')?.enumValues, pinned, circleNode }
  }

  it.each(['preserve', 'propagate'] as const)('adds the base name to the mapped values in OpenAPI 3.1 with %s', async (discriminator) => {
    expect((await parseShapes({ openapi: '3.1.0', discriminator })).values).toStrictEqual(['circle', 'Base'])
  })

  it.each(['preserve', 'propagate'] as const)('keeps only the mapped values in OpenAPI 3.0 with %s', async (discriminator) => {
    const { values, pinned } = await parseShapes({ openapi: '3.0.3', discriminator })

    expect(values).toStrictEqual(['circle'])
    expect(pinned).toStrictEqual([])
  })

  it.each(['preserve', 'propagate'] as const)('narrows a child that only references the base in OpenAPI 3.1 with %s', async (discriminator) => {
    const { circleNode } = await parseShapes({ openapi: '3.1.0', discriminator, circleAllOf: [] })

    expect(circleNode.type).toBe('intersection')
  })

  it.each(['preserve', 'propagate'] as const)('adds the base name when the base also has an annotation-only allOf with %s', async (discriminator) => {
    const spec = shapeSpec('3.1.0')
    ;(spec.components.schemas.Base as Record<string, unknown>).allOf = [{ description: 'Base details' }]
    const { node } = await adapterOas({ validate: false, discriminator }).parse({ type: 'data', data: spec })
    const base = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Base')!,
      'object',
    )

    expect(ast.schema.narrow(base!.properties.find((property) => property.name === 'kind')!.schema, 'enum')?.enumValues).toStrictEqual(['circle', 'Base'])
  })

  it.each(['preserve', 'propagate'] as const)('keeps the declared enum of the discriminator property in OpenAPI 3.1 with %s', async (discriminator) => {
    const spec = shapeSpec('3.1.0')
    ;(spec.components.schemas.Base.properties.kind as Record<string, unknown>).enum = ['circle']
    const { node } = await adapterOas({ validate: false, discriminator }).parse({ type: 'data', data: spec })
    const base = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'Base')!,
      'object',
    )

    expect(ast.schema.narrow(base!.properties.find((property) => property.name === 'kind')!.schema, 'enum')?.enumValues).toStrictEqual(['circle'])
  })

  it.each(['preserve', 'propagate'] as const)('keeps a child that only references the base as a reference in OpenAPI 3.0 with %s', async (discriminator) => {
    const { circleNode } = await parseShapes({ openapi: '3.0.3', discriminator, circleAllOf: [] })

    expect(circleNode.type).toBe('ref')
  })

  it.each(['preserve', 'propagate'] as const)('narrows the child to its own value in OpenAPI 3.1 with %s', async (discriminator) => {
    expect((await parseShapes({ openapi: '3.1.0', discriminator })).pinned).toStrictEqual([['circle']])
  })
})

describe('adapterOas macros', () => {
  const spec = {
    openapi: '3.0.0',
    info: { title: 'Docs', version: '1.0.0' },
    paths: {
      '/api/doc/{documentName}': { get: { responses: { '200': { description: 'ok' } } } },
      '/pets': { get: { operationId: 'listPets', responses: { '200': { description: 'ok' } } } },
    },
  }

  // The example in docs/5.x/how-to/customize.md.
  const macroOperationIdCasing = defineMacro({
    name: 'operation-id-casing',
    operation(node) {
      if (!node.method || !node.path) return undefined
      const slug = node.path
        .split(/[^a-zA-Z0-9]+/)
        .filter(Boolean)
        .join('-')
      const operationId = `${node.method.toLowerCase()}_${slug}`

      return node.operationId === operationId.toLowerCase() ? { ...node, operationId } : undefined
    },
  })

  async function readOperationIds(adapter: ReturnType<typeof adapterOas>): Promise<Record<string, Array<string>>> {
    const seen: Record<string, Array<string>> = { 'plugin-a': [], 'plugin-b': [] }
    const plugins = Object.entries(seen).map(([name, ids]) =>
      defineExtension({
        kind: 'plugin',
        meta: { name },
        hooks: {
          'kubb:plugin:visit:operation'(node) {
            ids.push(node.operationId)
          },
        },
      })(),
    )
    const { diagnostics } = await createKubb({ input: spec, output: { path: './gen' }, storage: memoryStorage(), adapter, plugins }).safeBuild()

    expect(Diagnostics.hasError(diagnostics)).toBe(false)
    return seen
  }

  it('gives every plugin the lowercased fallback operationId without macros', async () => {
    const ids = ['get_api-doc-documentname', 'listPets']

    await expect(readOperationIds(adapterOas())).resolves.toStrictEqual({ 'plugin-a': ids, 'plugin-b': ids })
  })

  it('gives every plugin the operations its macros rewrote', async () => {
    const ids = ['get_api-doc-documentName', 'listPets']

    await expect(readOperationIds(adapterOas({ macros: [macroOperationIdCasing] }))).resolves.toStrictEqual({ 'plugin-a': ids, 'plugin-b': ids })
  })

  it('runs the macros of a plugin on the operations its own macros rewrote', async () => {
    const seen: Array<string> = []
    const plugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'plugin-a' },
      setup(options) {
        addMacro(defineMacro({ name: 'suffix', operation: (node) => ({ ...node, operationId: `${node.operationId}Suffix` }) }))
        addTemplate(
          defineTemplate({
            kind: 'Operation',
            render(node) {
              seen.push(node.operationId)
              return null
            },
          }),
        )
        return options
      },
    })()
    const adapter = adapterOas({ macros: [macroOperationIdCasing] })

    const { diagnostics } = await createKubb({ input: spec, output: { path: './gen' }, storage: memoryStorage(), adapter, plugins: [plugin] }).safeBuild()

    expect(Diagnostics.hasError(diagnostics)).toBe(false)
    expect(seen).toStrictEqual(['get_api-doc-documentNameSuffix', 'listPetsSuffix'])
  })
})
