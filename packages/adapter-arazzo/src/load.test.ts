import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHarness, Diagnostics } from '@kubb/kit'
import { describe, expect, it, vi } from 'vitest'
import { adapterArazzo } from './adapter.ts'

describe('adapterArazzo loading & security', () => {
  const mocksDir = path.resolve(import.meta.dirname, '../mocks')
  const workflowsDir = path.join(mocksDir, 'workflows')

  it('parses JSON Arazzo documents and inline YAML/object data with root resolution', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-json-'))
    try {
      const jsonFile = path.join(tmpDir, 'flow.arazzo.json')
      writeFileSync(
        jsonFile,
        JSON.stringify({
          arazzo: '1.0.0',
          info: { title: 'JSON Flow', version: '1.0.0' },
          sourceDescriptions: [{ name: 'orders', url: path.join(mocksDir, 'orders.yaml'), type: 'openapi' }],
          workflows: [
            {
              workflowId: 'getOrder',
              inputs: { type: 'object', required: ['orderId'], properties: { orderId: { type: 'string' } } },
              steps: [{ stepId: 'load', operationId: '$sourceDescriptions.orders.GetOrder', outputs: { state: '$response.body#/orderState' } }],
              outputs: { state: '$steps.load.outputs.state' },
            },
          ],
        }),
      )

      const jsonRes = await adapterArazzo().parse({ type: 'path', path: jsonFile })
      expect(jsonRes.node.meta.title).toBe('JSON Flow')

      const inlineYaml = [
        'arazzo: 1.1.0',
        'info:',
        '  title: Inline With Root',
        '  version: 1.0.0',
        'sourceDescriptions:',
        '  - name: orders',
        '    url: ../orders.yaml',
        '    type: openapi',
        'workflows:',
        '  - workflowId: inlineGet',
        '    steps:',
        '      - stepId: getCustomer',
        '        operationId: $sourceDescriptions.orders.GetCustomer',
        '',
      ].join('\n')

      const inlineRes = await adapterArazzo().parse({ type: 'data', data: inlineYaml, root: workflowsDir })
      expect(inlineRes.node.operations[0]?.operationId).toBe('inlineGet')
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('rejects missing local files, non-1.x specs, and duplicate YAML keys with Diagnostics.Error', async () => {
    const adapter = adapterArazzo()

    const missingErr = await Promise.resolve(adapter.parse({ type: 'path', path: '/nonexistent/path/missing.arazzo.yaml' })).catch((e: unknown) => e)
    expect(Diagnostics.from(missingErr).code).toBe(Diagnostics.code.inputNotFound)

    const notArazzoErr = await Promise.resolve(adapter.parse({ type: 'data', data: 'openapi: 3.0.0\ninfo:\n  title: Bad\n  version: 1.0.0\npaths: {}' })).catch(
      (e: unknown) => e,
    )
    expect(Diagnostics.from(notArazzoErr).code).toBe(Diagnostics.code.invalidDocument)

    for (const badDoc of [
      '',
      JSON.stringify({ arazzo: '1.1.0', workflows: [] }),
      JSON.stringify({ arazzo: '1.1.0', info: { title: 'No Workflows', version: '1.0.0' } }),
    ]) {
      const err = await Promise.resolve(adapter.parse({ type: 'data', data: badDoc })).catch((e: unknown) => e)
      expect(Diagnostics.from(err).code).toBe(Diagnostics.code.invalidDocument)
    }

    const dupKeyErr = await Promise.resolve(
      adapter.parse({
        type: 'data',
        data: 'arazzo: 1.0.0\ninfo:\n  title: Dup\n  version: 1.0.0\n  version: 2.0.0\nsourceDescriptions: []\nworkflows: []',
      }),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(dupKeyErr).code).toBe(Diagnostics.code.invalidDocument)
  })

  it('enforces Harness read and net rules on sourceDescriptions and reports HTTP failures', async () => {
    const createOrderPath = path.join(workflowsDir, 'create-order.arazzo.yaml')
    const adapter = adapterArazzo()

    const deniedRead = await Promise.resolve(
      adapter.parse({ type: 'path', path: createOrderPath }, { harness: createHarness({ root: workflowsDir, security: { read: false }, locked: true }) }),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(deniedRead).code).toBe(Diagnostics.code.accessRefused)

    const fetch404 = vi.fn(async () => new Response('missing', { status: 404 }))
    const httpErr = await Promise.resolve(
      adapter.parse(
        { type: 'path', path: 'https://specs.example.com/missing.arazzo.yaml' },
        { harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: fetch404 } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(httpErr).code).toBe(Diagnostics.code.inputRequestFailed)

    const remoteArazzoWithFileRef = [
      'arazzo: 1.0.0',
      'info: { title: Remote, version: 1.0.0 }',
      'sourceDescriptions:',
      '  - name: local',
      '    url: file:///etc/passwd',
      '    type: openapi',
      'workflows: []',
    ].join('\n')
    const fetchOk = vi.fn(async () => new Response(remoteArazzoWithFileRef, { status: 200 }))
    const remoteLocalErr = await Promise.resolve(
      adapter.parse(
        { type: 'path', path: 'https://specs.example.com/flow.arazzo.yaml' },
        { harness: createHarness({ root: '/project', security: { net: { allow: ['specs.example.com'], transport: { guarded: true, fetch: fetchOk } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(remoteLocalErr).code).toBe(Diagnostics.code.accessRefused)

    const missingSourceRef = [
      'arazzo: 1.0.0',
      'info: { title: Missing Source, version: 1.0.0 }',
      'sourceDescriptions:',
      '  - name: missingApi',
      '    url: ./does-not-exist.yaml',
      '    type: openapi',
      'workflows: []',
    ].join('\n')
    const missingRefErr = await Promise.resolve(adapter.parse({ type: 'data', data: missingSourceRef, root: mocksDir })).catch((e: unknown) => e)
    expect(Diagnostics.from(missingRefErr)).toMatchObject({
      code: Diagnostics.code.refNotFound,
      location: { kind: 'document', pointer: '#/sourceDescriptions/0' },
    })
  })

  it('loads remote HTTP OpenAPI and sub-Arazzo sourceDescriptions and keeps YAML duplicate checks on query URLs', async () => {
    const specs: Record<string, string> = {
      'https://specs.example.com/workflows/main.arazzo.yaml': [
        'arazzo: 1.1.0',
        'info: { title: Remote Main, version: 1.0.0 }',
        'sourceDescriptions:',
        '  - { name: sub, url: ./sub.arazzo.yaml, type: arazzo }',
        '  - { name: orders, url: https://specs.example.com/orders.yaml, type: openapi }',
        'workflows:',
        '  - workflowId: mainFlow',
        '    steps:',
        '      - { stepId: s1, workflowId: $sourceDescriptions.sub.subFlow, outputs: { orderId: $outputs.orderId } }',
        '      - { stepId: s2, operationId: $sourceDescriptions.orders.GetOrder, outputs: { state: $response.body#/orderState } }',
        '    outputs:',
        '      orderId: $steps.s1.outputs.orderId',
        '      state: $steps.s2.outputs.state',
      ].join('\n'),
      'https://specs.example.com/workflows/sub.arazzo.yaml': [
        'arazzo: 1.1.0',
        'info: { title: Remote Sub, version: 1.0.0 }',
        'sourceDescriptions:',
        '  - { name: orders, url: ../orders.yaml, type: openapi }',
        'workflows:',
        '  - workflowId: subFlow',
        '    steps:',
        '      - { stepId: get, operationId: $sourceDescriptions.orders.GetOrder, outputs: { id: $response.body#/id } }',
        '    outputs:',
        '      orderId: $steps.get.outputs.id',
      ].join('\n'),
      'https://specs.example.com/orders.yaml': [
        'openapi: 3.0.3',
        'info: { title: Orders, version: 1.0.0 }',
        'paths:',
        '  /orders/{id}:',
        '    get:',
        '      operationId: GetOrder',
        '      responses:',
        '        "200":',
        '          description: ok',
        '          content:',
        '            application/json:',
        '              schema:',
        '                type: object',
        '                properties:',
        '                  id: { type: string }',
        '                  orderState: { type: string, enum: [DRAFT, APPROVED] }',
      ].join('\n'),
    }

    const remoteFetch = vi.fn(async (target: URL | string) => {
      const body = specs[String(target)]
      return body ? new Response(body, { status: 200 }) : new Response('missing', { status: 404 })
    })
    const harness = createHarness({ root: '/project', security: { net: { allow: ['specs.example.com'], transport: { guarded: true, fetch: remoteFetch } } } })
    const result = await adapterArazzo().parse({ type: 'path', path: 'https://specs.example.com/workflows/main.arazzo.yaml' }, { harness })

    expect(result.sources).toEqual(
      expect.arrayContaining([
        'https://specs.example.com/workflows/main.arazzo.yaml',
        'https://specs.example.com/workflows/sub.arazzo.yaml',
        'https://specs.example.com/orders.yaml',
      ]),
    )
    expect(result.node.operations).toHaveLength(1)

    const dupJsonInYamlUrl = '{"arazzo":"1.0.0","info":{"title":"A","version":"1","version":"2"},"sourceDescriptions":[],"workflows":[]}'
    const yamlQueryFetch = vi.fn(async () => new Response(dupJsonInYamlUrl, { status: 200 }))
    const dupErr = await Promise.resolve(
      adapterArazzo().parse(
        { type: 'path', path: 'https://specs.example.com/workflow.arazzo.yaml?rev=1' },
        { harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: yamlQueryFetch } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(dupErr).code).toBe(Diagnostics.code.invalidDocument)
  })
})
