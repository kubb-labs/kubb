import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createKubb, defineExtension, isExtensionManifest, manifestProblems, memoryStorage } from '@kubb/core'
import { ast, createHarness, type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it, vi } from 'vitest'
import manifest from '../kubb-extension.json'
import { adapterArazzo } from './adapter.ts'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import type { ResolvedWorkflowExtension } from './types.ts'

describe('adapterArazzo', () => {
  const mocksDir = path.resolve(import.meta.dirname, '../mocks')
  const createOrderPath = path.join(mocksDir, 'workflows/create-order.arazzo.yaml')
  const completeCheckoutPath = path.join(mocksDir, 'workflows/complete-checkout.arazzo.yaml')
  const reviewOrderPath = path.join(mocksDir, 'workflows/review-order.arazzo.yaml')
  const ordersPath = path.join(mocksDir, 'orders.yaml')
  const checkoutPath = path.join(mocksDir, 'checkout.yaml')
  const shippingPath = path.join(mocksDir, 'shipping.yaml')
  const commonPath = path.join(mocksDir, 'common.yaml')

  it('parses create-order workflow, resolves cross-file OAS $refs, and infers discriminated Customer output types', async () => {
    const adapter = adapterArazzo()
    const result = await adapter.parse({ type: 'path', path: createOrderPath })
    const { node, document, sources } = result

    expect(node.meta.title).toBe('Create Customer & Order')
    expect(node.meta.version).toBe('1.0.0')
    expect(document?.workflows[0]?.workflowId).toBe('createCustomerAndOrder')

    expect(sources).toContain(createOrderPath)
    expect(sources).toContain(ordersPath)
    expect(sources).toContain(commonPath)

    const inputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'CreateCustomerAndOrderInput')!,
      'object',
    )
    expect(inputSchema).not.toBeNull()
    expect(inputSchema?.properties.map((prop) => ({ name: prop.name, required: prop.required, type: prop.schema.type }))).toStrictEqual([
      { name: 'customerName', required: true, type: 'string' },
      { name: 'email', required: true, type: 'string' },
      { name: 'companyName', required: true, type: 'string' },
      { name: 'loyaltyPoints', required: true, type: 'integer' },
      { name: 'item', required: true, type: 'string' },
      { name: 'prefix', required: true, type: 'string' },
    ])

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'CreateCustomerAndOrderOutput')!,
      'object',
    )
    expect(outputSchema).not.toBeNull()
    expect(outputSchema?.properties.map((prop) => ({ name: prop.name, required: prop.required, type: prop.schema.type }))).toStrictEqual([
      { name: 'customerId', required: true, type: 'string' },
      { name: 'orderId', required: true, type: 'string' },
      { name: 'initialEtag', required: true, type: 'string' },
    ])

    expect(node.operations).toHaveLength(1)
    const op = node.operations[0]!
    expect(op.operationId).toBe('createCustomerAndOrder')
    expect(ast.http.isOperation(op)).toBe(false)

    const ext = op.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.arazzoSpecSlug).toBe('create-order')
    expect(ext.steps).toHaveLength(2)
    expect(ext.steps[0]).toMatchObject({
      stepId: 'createCustomer',
      target: {
        kind: 'http',
        sourceName: 'orders',
        oasSpecSlug: 'orders',
        operationId: 'CreateCustomer',
        fnName: 'createCustomer',
        method: 'POST',
        path: '/v1/customers',
      },
      parameters: [
        { name: 'Idempotency-Key', in: 'header', value: '{$inputs.prefix}-customer' },
        { name: 'X-Role-Override', in: 'header', value: 'AGENT' },
      ],
      successCriteria: [{ condition: '$statusCode == 201' }],
    })
  })

  it('resolves multi-sourceDescriptions, nested Arazzo sub-workflows, retry polling, and step version chains in complete-checkout', async () => {
    const adapter = adapterArazzo()
    const { node, sources } = await adapter.parse({ type: 'path', path: completeCheckoutPath })

    expect(sources).toEqual(expect.arrayContaining([completeCheckoutPath, createOrderPath, ordersPath, checkoutPath, shippingPath, commonPath]))

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'CompleteCheckoutOutput')!,
      'object',
    )
    expect(outputSchema?.properties.map((prop) => ({ name: prop.name, type: prop.schema.type }))).toStrictEqual([
      { name: 'customerId', type: 'string' },
      { name: 'orderId', type: 'string' },
      { name: 'checkoutId', type: 'string' },
      { name: 'shipmentId', type: 'string' },
      { name: 'trackingNote', type: 'string' },
    ])

    const op = node.operations[0]!
    const ext = op.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.steps).toHaveLength(6)
    expect(ext.steps[0]).toMatchObject({
      stepId: 'setupOrder',
      target: {
        kind: 'workflow',
        sourceName: 'orderSetup',
        arazzoSpecSlug: 'create-order',
        workflowId: 'createCustomerAndOrder',
        fnName: 'createCustomerAndOrder',
      },
    })
    expect(ext.steps[2]).toMatchObject({
      stepId: 'awaitCheckoutReady',
      onFailure: [{ name: 'pollUntilReady', type: 'retry', retryAfter: 0.05, retryLimit: 12 }],
    })
    expect(ext.steps[5]).toMatchObject({
      stepId: 'awaitShipment',
      target: {
        kind: 'http',
        sourceName: 'shipping',
        oasSpecSlug: 'shipping',
        operationId: 'GetShipment',
      },
    })

    const sharedSubDoc = {
      arazzo: '1.1.0',
      info: { title: 'Shared Sub Caller', version: '1.0.0' },
      sourceDescriptions: [
        { name: 'setup', url: './create-order.arazzo.yaml', type: 'arazzo' },
        { name: 'setupDup', url: './create-order.arazzo.yaml', type: 'arazzo' },
      ],
      workflows: [
        { workflowId: 'first', steps: [{ stepId: 's1', workflowId: '$sourceDescriptions.setup.createCustomerAndOrder' }] },
        { workflowId: 'second', steps: [{ stepId: 's1', workflowId: '$sourceDescriptions.setupDup.createCustomerAndOrder' }] },
      ],
    }
    const sharedRes = await adapterArazzo().parse({ type: 'data', data: sharedSubDoc, root: path.join(mocksDir, 'workflows') })
    expect(sharedRes.node.operations).toHaveLength(2)
  })

  it('infers static enum output types across $refs and preserves goto 412 recovery metadata in review-order', async () => {
    const adapter = adapterArazzo()
    const { node } = await adapter.parse({ type: 'path', path: reviewOrderPath })

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'ReviewAndApproveOrderOutput')!,
      'object',
    )
    const orderStateProp = outputSchema?.properties.find((prop) => prop.name === 'orderState')
    expect(orderStateProp?.schema).toMatchObject({
      type: 'enum',
      name: null,
      enumValues: ['DRAFT', 'IN_REVIEW', 'APPROVED'],
    })
    expect(outputSchema?.properties.find((prop) => prop.name === 'finalEtag')?.schema.type).toBe('string')
    expect(outputSchema?.properties.find((prop) => prop.name === 'approvedBy')?.schema.type).toBe('string')

    const ext = node.operations[0]?.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.steps[1]).toMatchObject({
      stepId: 'saveNotes',
      onFailure: [
        {
          name: 'refetchOnEtagConflict',
          type: 'goto',
          stepId: 'loadOrder',
          criteria: [{ condition: '$statusCode == 412' }],
        },
      ],
    })
  })

  it('surfaces a structured KUBB_REF_NOT_FOUND diagnostic when an Arazzo step points to a missing operationId', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-diag-'))
    try {
      const brokenSpecPath = path.join(tmpDir, 'broken.arazzo.yaml')
      const content = [
        'arazzo: 1.1.0',
        'info:',
        '  title: Broken Workflow',
        '  version: 1.0.0',
        'sourceDescriptions:',
        '  - name: orders',
        `    url: ${JSON.stringify(ordersPath)}`,
        '    type: openapi',
        'workflows:',
        '  - workflowId: brokenFlow',
        '    steps:',
        '      - stepId: badStep',
        '        operationId: $sourceDescriptions.orders.NonExistentOperation',
        '',
      ].join('\n')
      writeFileSync(brokenSpecPath, content)

      const adapter = adapterArazzo()
      const err = await adapter.validate(brokenSpecPath).catch((caught: unknown) => caught)
      expect(Diagnostics.isError(err)).toBe(true)
      if (Diagnostics.isError(err)) {
        expect(err.diagnostic.code).toBe(Diagnostics.code.refNotFound)
        expect(err.diagnostic.message).toMatch(/NonExistentOperation/)
        expect(err.diagnostic.location).toStrictEqual({ kind: 'operation', pointer: '#/workflows/0/steps/0' })
        const range = adapter.locate?.(content, err.diagnostic.location!)
        expect(range).toBeDefined()
        expect(content.slice(range!.start, range!.end)).toContain('badStep')
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('integrates with createKubb so plugins receive workflow schemas, linked refs, and GenericOperationNode', async () => {
    const visitedSchemas: Array<string> = []
    const visitedOperations: Array<{ id: string; isHttp: boolean }> = []

    const testPlugin = defineExtension({
      kind: 'plugin',
      meta: { name: 'test-plugin' },
      hooks: {
        'kubb:plugin:visit:schema'(node) {
          if (node.name) visitedSchemas.push(node.name)
        },
        'kubb:plugin:visit:operation'(op) {
          visitedOperations.push({ id: op.operationId, isHttp: ast.http.isOperation(op) })
        },
      },
    })()

    const kubb = createKubb({
      root: '.',
      input: createOrderPath,
      output: { path: './gen' },
      adapter: adapterArazzo(),
      plugins: [testPlugin],
      parsers: [],
      reporters: [],
      storage: memoryStorage(),
    })

    const { input } = await kubb.build()
    expect(input).not.toBeNull()
    if (!input) throw new Error('Expected Kubb build to produce an InputNode')

    expect(visitedSchemas).toStrictEqual(['CreateCustomerAndOrderInput', 'CreateCustomerAndOrderOutput'])
    expect(visitedOperations).toStrictEqual([{ id: 'createCustomerAndOrder', isHttp: false }])
    expect([...ast.graph.getUsedNames(input.operations, input.schemas)]).toStrictEqual(['CreateCustomerAndOrderInput', 'CreateCustomerAndOrderOutput'])
  })

  it('reuses cache per (source, harness) and restores deprecated document and sources getters', async () => {
    const adapter = adapterArazzo()
    const sourceA = { type: 'path', path: createOrderPath } as const
    const sourceB = { type: 'path', path: reviewOrderPath } as const

    const firstA = await adapter.parse(sourceA)
    const docA = adapter.document
    await adapter.parse(sourceB)
    const cachedA = await adapter.parse(sourceA)

    expect(cachedA.node).toBe(firstA.node)
    expect(adapter.document).toBe(docA)
    expect(adapter.sources).toStrictEqual(firstA.sources)
  })

  it('gives two overlapping parses on one instance their own sources and document', async () => {
    const adapter = adapterArazzo()
    const [first, second] = await Promise.all([adapter.parse({ type: 'path', path: createOrderPath }), adapter.parse({ type: 'path', path: reviewOrderPath })])

    expect(first.sources).toContain(createOrderPath)
    expect(second.sources).toContain(reviewOrderPath)
    expect(first.document).not.toBe(second.document)
  })

  it('does not reuse a cached parse across distinct harnesses or poison cache on abort', async () => {
    const source = { type: 'path', path: 'https://specs.example.com/flow.arazzo.yaml' } as const
    const minimalYaml = 'arazzo: 1.0.0\ninfo:\n  title: Remote Flow\n  version: 1.0.0\nsourceDescriptions: []\nworkflows: []\n'
    const makeHarness = () => {
      const fetch = vi.fn(async () => new Response(minimalYaml, { status: 200 }))
      return { fetch, harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch } } } }) }
    }

    const first = makeHarness()
    const second = makeHarness()
    const adapter = adapterArazzo()

    await adapter.parse(source, { harness: first.harness })
    await adapter.parse(source, { harness: first.harness })
    await adapter.parse(source, { harness: second.harness })

    expect(first.fetch).toHaveBeenCalledOnce()
    expect(second.fetch).toHaveBeenCalledOnce()

    const inlineSource = { type: 'data', data: minimalYaml } as const
    const controller = new AbortController()
    controller.abort(new Error('canceled'))
    await expect(adapter.parse(inlineSource, { signal: controller.signal })).rejects.toThrow('canceled')
    await expect(adapter.parse(inlineSource)).resolves.toMatchObject({ document: { info: { title: 'Remote Flow' } } })
  })

  it('applies Kubb default options (integerType bigint, validate false), preserves raw options, and round-trips ast.json', async () => {
    expect(adapterArazzo().options).toStrictEqual({})
    expect(adapterArazzo({ unknownType: 'any' }).options).toStrictEqual({ unknownType: 'any' })

    const spec = {
      arazzo: '1.0.0',
      info: { title: 'Defaults Check', version: '1.0.0' },
      sourceDescriptions: [],
      workflows: [
        {
          workflowId: 'idFlow',
          inputs: {
            type: 'object',
            properties: {
              bigId: { type: 'integer', format: 'int64' },
              kind: { type: 'string', enum: ['A', 'B'] },
            },
          },
          steps: [],
        },
      ],
    }

    const defaultResult = await adapterArazzo().parse({ type: 'data', data: spec })
    const defaultInput = ast.schema.narrow(defaultResult.node.schemas[0]!, 'object')
    expect(defaultInput?.properties[0]?.schema.type).toBe('bigint')

    const text = ast.json.stringify(defaultResult.node)
    expect(ast.json.parse(text)).toEqual(defaultResult.node)

    const rootEnumsResult = await adapterArazzo({ integerType: 'number', enums: 'root' }).parse({ type: 'data', data: spec })
    expect(rootEnumsResult.node.schemas.map((schema) => schema.name)).toContain('IdFlowInputKindEnum')
    const numberInput = ast.schema.narrow(
      rootEnumsResult.node.schemas.find((schema) => schema.name === 'IdFlowInput')!,
      'object',
    )
    expect(numberInput?.pointer).toBe('#/workflows/0/inputs')
    expect(numberInput?.properties[0]?.schema.type).toBe('integer')
  })

  it('reports KUBB_INVALID_SPEC warnings only when validate is true and throws with throwOnError', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-val-'))
    try {
      const invalidPath = path.join(tmpDir, 'dup.arazzo.yaml')
      writeFileSync(
        invalidPath,
        [
          'arazzo: 1.0.0',
          'info:',
          '  title: Dup Check',
          '  version: 1.0.0',
          'sourceDescriptions: []',
          'workflows:',
          '  - workflowId: sameFlow',
          '    steps: []',
          '  - workflowId: sameFlow',
          '    steps: []',
          '',
        ].join('\n'),
      )

      const collectWarnings = async (adapter: ReturnType<typeof adapterArazzo>) => {
        const diagnostics: Array<Diagnostic> = []
        await Diagnostics.scope(
          (diagnostic) => diagnostics.push(diagnostic),
          async () => {
            await adapter.parse({ type: 'path', path: invalidPath })
          },
        )
        return diagnostics.filter((diagnostic) => diagnostic.code === Diagnostics.code.invalidSpec)
      }

      expect(await collectWarnings(adapterArazzo())).toStrictEqual([])
      expect((await collectWarnings(adapterArazzo({ validate: true }))).length).toBeGreaterThan(0)

      await expect(adapterArazzo().validate(invalidPath)).resolves.toBeUndefined()
      const err = await adapterArazzo()
        .validate(invalidPath, { throwOnError: true })
        .catch((caught: unknown) => caught)
      expect(Diagnostics.from(err)).toMatchObject({ code: Diagnostics.code.invalidSpec, severity: 'error' })

      const multiErrorPath = path.join(tmpDir, 'multi-err.arazzo.yaml')
      const badOasPath = path.join(tmpDir, 'bad-oas.yaml')
      writeFileSync(
        badOasPath,
        'openapi: 3.0.3\ninfo: { title: Bad OAS, version: 1.0.0 }\npaths:\n  /x:\n    get:\n      operationId: getX\n      responses:\n        "200": {}\n',
      )
      const multiErrorContent = [
        'arazzo: 1.0.0',
        'info: { title: "", version: "" }',
        'sourceDescriptions:',
        '  - { name: badOas, url: ./bad-oas.yaml, type: openapi }',
        '  - { name: missingUrl, url: "", type: openapi }',
        'workflows:',
        '  - { workflowId: okFlow, steps: [{ stepId: s1, operationId: $sourceDescriptions.badOas.getX }, { stepId: s2, operationId: $sourceDescriptions.badOas.missingOp }] }',
      ].join('\n')
      writeFileSync(multiErrorPath, multiErrorContent)
      const multiErr = await adapterArazzo()
        .validate(multiErrorPath, { throwOnError: true })
        .catch((caught: unknown) => caught)
      expect(Diagnostics.from(multiErr).message).toContain('info.title')
      expect(Diagnostics.from(multiErr).message).toContain('info.version')
      expect(Diagnostics.from(multiErr).message).toContain('missingOp')
      expect(Diagnostics.from(multiErr).message.split('\n').length).toBeGreaterThanOrEqual(4)

      const oasPointerPath = path.join(tmpDir, 'oas-pointer.arazzo.yaml')
      const oasPointerContent = [
        'arazzo: 1.0.0',
        'info: { title: Valid Title, version: 1.0.0 }',
        'sourceDescriptions:',
        '  - { name: badOas, url: ./bad-oas.yaml, type: openapi }',
        'workflows:',
        '  - { workflowId: okFlow, steps: [{ stepId: s1, operationId: $sourceDescriptions.badOas.getX }] }',
      ].join('\n')
      writeFileSync(oasPointerPath, oasPointerContent)
      const oasErr = await adapterArazzo()
        .validate(oasPointerPath, { throwOnError: true })
        .catch((caught: unknown) => caught)
      expect(Diagnostics.isError(oasErr)).toBe(true)
      if (Diagnostics.isError(oasErr)) {
        expect(oasErr.diagnostic.location).toStrictEqual({ kind: 'document', pointer: '#/sourceDescriptions/0' })
        const range = adapterArazzo().locate?.(oasPointerContent, oasErr.diagnostic.location!)
        expect(oasPointerContent.slice(range!.start, range!.end)).toContain('badOas')
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('ships a valid kubb-extension.json manifest', () => {
    const raw: unknown = manifest
    expect(isExtensionManifest(raw)).toBe(true)
    if (isExtensionManifest(raw)) {
      expect(manifestProblems(raw)).toStrictEqual([])
    }
  })
})
