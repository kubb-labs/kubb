import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHarness, Diagnostics } from '@kubb/kit'
import { describe, expect, it, vi } from 'vitest'
import { adapterArazzo } from './adapter.ts'

describe('adapterArazzo loading & security', () => {
  const petcareDir = path.resolve(import.meta.dirname, '../mocks/petcare')
  const workflowsDir = path.join(petcareDir, 'workflows')

  it('parses JSON Arazzo documents and inline YAML/object data with root resolution', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-json-'))
    try {
      const jsonFile = path.join(tmpDir, 'flow.arazzo.json')
      writeFileSync(
        jsonFile,
        JSON.stringify({
          arazzo: '1.0.0',
          info: { title: 'JSON Flow', version: '1.0.0' },
          sourceDescriptions: [{ name: 'clinic', url: path.join(petcareDir, 'clinic-visits.yaml'), type: 'openapi' }],
          workflows: [
            {
              workflowId: 'getVisit',
              inputs: { type: 'object', required: ['visitId'], properties: { visitId: { type: 'string' } } },
              steps: [{ stepId: 'load', operationId: '$sourceDescriptions.clinic.RetrieveVisit', outputs: { state: '$response.body#/visitState' } }],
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
        '  - name: clinic',
        '    url: ../clinic-visits.yaml',
        '    type: openapi',
        'workflows:',
        '  - workflowId: inlineGet',
        '    steps:',
        '      - stepId: getPet',
        '        operationId: $sourceDescriptions.clinic.RetrievePet',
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

    const dupKeyErr = await Promise.resolve(
      adapter.parse({
        type: 'data',
        data: 'arazzo: 1.0.0\ninfo:\n  title: Dup\n  version: 1.0.0\n  version: 2.0.0\nsourceDescriptions: []\nworkflows: []',
      }),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(dupKeyErr).code).toBe(Diagnostics.code.invalidDocument)
  })

  it('enforces Harness read and net rules on sourceDescriptions and reports HTTP failures', async () => {
    const registerPetPath = path.join(workflowsDir, 'register-pet-visit.arazzo.yaml')
    const adapter = adapterArazzo()

    const deniedRead = await Promise.resolve(
      adapter.parse({ type: 'path', path: registerPetPath }, { harness: createHarness({ root: workflowsDir, security: { read: false }, locked: true }) }),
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

    const remoteArazzoWithLocalRef = [
      'arazzo: 1.0.0',
      'info: { title: Remote, version: 1.0.0 }',
      'sourceDescriptions:',
      '  - name: local',
      '    url: ./clinic-visits.yaml',
      '    type: openapi',
      'workflows: []',
    ].join('\n')
    const fetchOk = vi.fn(async () => new Response(remoteArazzoWithLocalRef, { status: 200 }))
    const remoteLocalErr = await Promise.resolve(
      adapter.parse(
        { type: 'path', path: 'https://specs.example.com/flow.arazzo.yaml' },
        { harness: createHarness({ root: '/project', security: { net: { allow: ['specs.example.com'], transport: { guarded: true, fetch: fetchOk } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(remoteLocalErr).code).toBe(Diagnostics.code.invalidDocument)

    const missingSourceRef = [
      'arazzo: 1.0.0',
      'info: { title: Missing Source, version: 1.0.0 }',
      'sourceDescriptions:',
      '  - name: missingApi',
      '    url: ./does-not-exist.yaml',
      '    type: openapi',
      'workflows: []',
    ].join('\n')
    const missingRefErr = await Promise.resolve(adapter.parse({ type: 'data', data: missingSourceRef, root: petcareDir })).catch((e: unknown) => e)
    expect(Diagnostics.from(missingRefErr)).toMatchObject({
      code: Diagnostics.code.refNotFound,
      location: { kind: 'document', pointer: '#/sourceDescriptions/0' },
    })
  })

  it.each([
    [401, 'Kubb sends no credentials'],
    [404, 'confirm it serves the Arazzo document'],
    [418, 'URL that serves the Arazzo document'],
    [503, 'The server failed while serving the document'],
  ])('reports HTTP %i as KUBB_INPUT_REQUEST_FAILED naming the URL', async (status, help) => {
    const url = 'https://specs.example.com/workflow.arazzo.yaml'
    const fetchStatus = vi.fn(async () => new Response('nope', { status }))
    const err = await Promise.resolve(
      adapterArazzo().parse(
        { type: 'path', path: url },
        { harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: fetchStatus } } } }) },
      ),
    ).catch((e: unknown) => e)

    expect(Diagnostics.from(err)).toMatchObject({ code: Diagnostics.code.inputRequestFailed })
    expect(Diagnostics.from(err).message).toContain(`HTTP ${status}`)
    expect(Diagnostics.from(err).help).toContain(help)
  })

  it('reports unreachable hosts, query-string YAML duplicate keys, and forwards AbortSignal', async () => {
    const url = 'https://specs.example.com/workflow.arazzo.yaml?rev=1'
    const connFailure = new TypeError('fetch failed', { cause: new AggregateError([new Error('connect ECONNREFUSED 127.0.0.1:8000')], '') })
    const failingFetch = vi.fn(async () => {
      throw connFailure
    })
    const unreachableErr = await Promise.resolve(
      adapterArazzo().parse(
        { type: 'path', path: url },
        { harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: failingFetch } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(unreachableErr)).toMatchObject({
      code: Diagnostics.code.inputUnreachable,
      message: `Cannot reach ${url}: connect ECONNREFUSED 127.0.0.1:8000`,
    })

    const dupJsonInYamlUrl = '{"arazzo":"1.0.0","info":{"title":"A","version":"1","version":"2"},"sourceDescriptions":[],"workflows":[]}'
    const yamlQueryFetch = vi.fn(async () => new Response(dupJsonInYamlUrl, { status: 200 }))
    const dupErr = await Promise.resolve(
      adapterArazzo().parse(
        { type: 'path', path: url },
        { harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: yamlQueryFetch } } } }) },
      ),
    ).catch((e: unknown) => e)
    expect(Diagnostics.from(dupErr).code).toBe(Diagnostics.code.invalidDocument)

    const controller = new AbortController()
    let seenSignal: AbortSignal | undefined
    const signalFetch = vi.fn(async (_url: URL | string, init?: RequestInit) => {
      seenSignal = init?.signal ?? undefined
      controller.abort(new Error('canceled'))
      return new Response('arazzo: 1.0.0\ninfo: { title: X, version: 1.0.0 }\nsourceDescriptions: []\nworkflows: []\n', { status: 200 })
    })
    await Promise.resolve(
      adapterArazzo().parse(
        { type: 'path', path: 'https://specs.example.com/ok.arazzo.yaml' },
        {
          signal: controller.signal,
          harness: createHarness({ root: '/project', security: { net: { transport: { guarded: true, fetch: signalFetch } } } }),
        },
      ),
    ).catch(() => undefined)
    expect(seenSignal?.aborted).toBe(true)
  })
})
