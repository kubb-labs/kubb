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
  const petcareDir = path.resolve(import.meta.dirname, '../mocks/petcare')
  const registerPetVisitPath = path.join(petcareDir, 'workflows/register-pet-visit.arazzo.yaml')
  const walkInCheckInPath = path.join(petcareDir, 'workflows/walk-in-check-in.arazzo.yaml')
  const vetDischargePath = path.join(petcareDir, 'workflows/vet-discharge-review.arazzo.yaml')
  const clinicVisitsPath = path.join(petcareDir, 'clinic-visits.yaml')
  const intakeFlowPath = path.join(petcareDir, 'intake-flow.yaml')
  const labDiagnosticsPath = path.join(petcareDir, 'lab-diagnostics.yaml')
  const sharedComponentsPath = path.join(petcareDir, 'shared-components.yaml')

  it('parses register-pet-visit workflow, resolves cross-file OAS $refs, and infers discriminated Pet output types', async () => {
    const adapter = adapterArazzo()
    const result = await adapter.parse({ type: 'path', path: registerPetVisitPath })
    const { node, document, sources } = result

    expect(node.meta.title).toBe('Register Pet & Open Clinic Visit')
    expect(node.meta.version).toBe('1.0.0')
    expect(document?.workflows[0]?.workflowId).toBe('registerPetAndOpenVisit')

    expect(sources).toContain(registerPetVisitPath)
    expect(sources).toContain(clinicVisitsPath)
    expect(sources).toContain(sharedComponentsPath)

    const inputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'RegisterPetAndOpenVisitInput')!,
      'object',
    )
    expect(inputSchema).not.toBeNull()
    expect(inputSchema?.properties.map((prop) => ({ name: prop.name, required: prop.required, type: prop.schema.type }))).toStrictEqual([
      { name: 'petName', required: true, type: 'string' },
      { name: 'ownerName', required: true, type: 'string' },
      { name: 'breed', required: true, type: 'string' },
      { name: 'weightGrams', required: true, type: 'integer' },
      { name: 'reason', required: true, type: 'string' },
      { name: 'idempotencyPrefix', required: true, type: 'string' },
    ])

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'RegisterPetAndOpenVisitOutput')!,
      'object',
    )
    expect(outputSchema).not.toBeNull()
    expect(outputSchema?.properties.map((prop) => ({ name: prop.name, required: prop.required, type: prop.schema.type }))).toStrictEqual([
      { name: 'petId', required: true, type: 'string' },
      { name: 'visitId', required: true, type: 'string' },
      { name: 'initialEtag', required: true, type: 'string' },
    ])

    expect(node.operations).toHaveLength(1)
    const op = node.operations[0]!
    expect(op.operationId).toBe('registerPetAndOpenVisit')
    expect(ast.http.isOperation(op)).toBe(false)

    const ext = op.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.arazzoSpecSlug).toBe('register-pet-visit')
    expect(ext.steps).toHaveLength(2)
    expect(ext.steps[0]).toMatchObject({
      stepId: 'registerPet',
      target: {
        kind: 'http',
        sourceName: 'clinicVisits',
        oasSpecSlug: 'clinic-visits',
        operationId: 'RegisterPet',
        fnName: 'registerPet',
        method: 'POST',
        path: '/v1/pets',
      },
      parameters: [
        { name: 'Idempotency-Key', in: 'header', value: '{$inputs.idempotencyPrefix}-pet' },
        { name: 'X-Role-Override', in: 'header', value: 'RECEPTION' },
      ],
      successCriteria: [{ condition: '$statusCode == 201' }],
    })
  })

  it('resolves multi-sourceDescriptions, nested Arazzo sub-workflows, retry polling, and step version chains in walk-in-check-in', async () => {
    const adapter = adapterArazzo()
    const { node, sources } = await adapter.parse({ type: 'path', path: walkInCheckInPath })

    expect(sources).toEqual(
      expect.arrayContaining([walkInCheckInPath, registerPetVisitPath, clinicVisitsPath, intakeFlowPath, labDiagnosticsPath, sharedComponentsPath]),
    )

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'CompleteWalkInCheckInOutput')!,
      'object',
    )
    expect(outputSchema?.properties.map((prop) => ({ name: prop.name, type: prop.schema.type }))).toStrictEqual([
      { name: 'petId', type: 'string' },
      { name: 'visitId', type: 'string' },
      { name: 'checkInId', type: 'string' },
      { name: 'labOrderId', type: 'string' },
      { name: 'labSummary', type: 'string' },
    ])

    const op = node.operations[0]!
    const ext = op.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.steps).toHaveLength(6)
    expect(ext.steps[0]).toMatchObject({
      stepId: 'setupPetAndVisit',
      target: {
        kind: 'workflow',
        sourceName: 'petSetup',
        arazzoSpecSlug: 'register-pet-visit',
        workflowId: 'registerPetAndOpenVisit',
        fnName: 'registerPetAndOpenVisit',
      },
    })
    expect(ext.steps[2]).toMatchObject({
      stepId: 'awaitCheckInReady',
      onFailure: [{ name: 'pollUntilInteractive', type: 'retry', retryAfter: 0.05, retryLimit: 12 }],
    })
    expect(ext.steps[5]).toMatchObject({
      stepId: 'awaitLabResults',
      target: {
        kind: 'http',
        sourceName: 'labDiagnostics',
        oasSpecSlug: 'lab-diagnostics',
        operationId: 'RetrieveLabOrder',
      },
    })
  })

  it('infers static enum output types across $refs and preserves goto 412 recovery metadata in vet-discharge-review', async () => {
    const adapter = adapterArazzo()
    const { node } = await adapter.parse({ type: 'path', path: vetDischargePath })

    const outputSchema = ast.schema.narrow(
      node.schemas.find((schema) => schema.name === 'ReviewAndDischargeVisitOutput')!,
      'object',
    )
    const visitStateProp = outputSchema?.properties.find((prop) => prop.name === 'visitState')
    expect(visitStateProp?.schema).toMatchObject({
      type: 'enum',
      name: null,
      enumValues: ['VET_NOTES', 'DISCHARGE_REVIEW', 'DISCHARGED'],
    })
    expect(outputSchema?.properties.find((prop) => prop.name === 'finalEtag')?.schema.type).toBe('string')
    expect(outputSchema?.properties.find((prop) => prop.name === 'dischargedBy')?.schema.type).toBe('string')

    const ext = node.operations[0]?.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
    expect(ext.steps[1]).toMatchObject({
      stepId: 'saveVetNotes',
      onFailure: [
        {
          name: 'refetchOnEtagConflict',
          type: 'goto',
          stepId: 'loadVisit',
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
        '  - name: clinic',
        `    url: ${JSON.stringify(clinicVisitsPath)}`,
        '    type: openapi',
        'workflows:',
        '  - workflowId: brokenFlow',
        '    steps:',
        '      - stepId: badStep',
        '        operationId: $sourceDescriptions.clinic.NonExistentOperation',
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
      input: registerPetVisitPath,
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

    expect(visitedSchemas).toStrictEqual(['RegisterPetAndOpenVisitInput', 'RegisterPetAndOpenVisitOutput'])
    expect(visitedOperations).toStrictEqual([{ id: 'registerPetAndOpenVisit', isHttp: false }])
    expect([...ast.graph.getUsedNames(input.operations, input.schemas)]).toStrictEqual(['RegisterPetAndOpenVisitInput', 'RegisterPetAndOpenVisitOutput'])
  })

  it('reuses cache per (source, harness) and restores deprecated document and sources getters', async () => {
    const adapter = adapterArazzo()
    const sourceA = { type: 'path', path: registerPetVisitPath } as const
    const sourceB = { type: 'path', path: vetDischargePath } as const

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
    const [first, second] = await Promise.all([
      adapter.parse({ type: 'path', path: registerPetVisitPath }),
      adapter.parse({ type: 'path', path: vetDischargePath }),
    ])

    expect(first.sources).toContain(registerPetVisitPath)
    expect(second.sources).toContain(vetDischargePath)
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
      writeFileSync(
        multiErrorPath,
        [
          'arazzo: 1.0.0',
          'info: { title: "", version: "" }',
          'sourceDescriptions:',
          '  - { name: badOas, url: ./bad-oas.yaml, type: openapi }',
          'workflows:',
          '  - { workflowId: okFlow, steps: [{ stepId: s1, operationId: $sourceDescriptions.badOas.getX }] }',
        ].join('\n'),
      )
      const multiErr = await adapterArazzo()
        .validate(multiErrorPath, { throwOnError: true })
        .catch((caught: unknown) => caught)
      expect(Diagnostics.from(multiErr).message).toContain('info.title')
      expect(Diagnostics.from(multiErr).message).toContain('info.version')
      expect(Diagnostics.from(multiErr).message.split('\n').length).toBeGreaterThanOrEqual(3)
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
