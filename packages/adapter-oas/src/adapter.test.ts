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
