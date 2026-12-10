import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ast, Diagnostics } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { adapterArazzo } from './adapter.ts'
import { ARAZZO_EXTENSION_KEY } from './constants.ts'
import type { ResolvedWorkflowExtension } from './types.ts'

describe('adapterArazzo workflow resolution', () => {
  const clinicVisitsPath = path.resolve(import.meta.dirname, '../mocks/petcare/clinic-visits.yaml')

  it('resolves operationPath, intra-document forward workflowId, dotted operationIds, and $defs/components.inputs refs', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-wf-'))
    try {
      const oasPath = path.join(tmpDir, 'dotted.yaml')
      writeFileSync(
        oasPath,
        [
          'openapi: 3.0.3',
          'info: { title: Dotted, version: 1.0.0 }',
          'paths:',
          '  /providers:',
          '    get:',
          '      operationId: providers.list',
          '      responses:',
          '        "200":',
          '          description: ok',
          '          content:',
          '            application/json:',
          '              schema:',
          '                type: object',
          '                properties:',
          '                  total: { type: integer }',
        ].join('\n'),
      )

      const arazzoDoc = {
        arazzo: '1.1.0',
        info: { title: 'Workflow Resolution', version: '1.0.0' },
        sourceDescriptions: [
          { name: 'clinic', url: clinicVisitsPath, type: 'openapi' },
          { name: 'dotted', url: oasPath, type: 'openapi' },
        ],
        components: {
          inputs: {
            SharedPaging: {
              type: 'object',
              properties: { page: { type: 'integer' } },
            },
          },
        },
        workflows: [
          {
            workflowId: 'parentFlow',
            inputs: {
              type: 'object',
              properties: {
                paging: { $ref: '#/components/inputs/SharedPaging' },
                tag: { $ref: '#/$defs/TagFilter' },
              },
              $defs: {
                TagFilter: { type: 'string' },
              },
            },
            steps: [
              {
                stepId: 'callChild',
                workflowId: 'childFlow',
                outputs: { total: '$outputs.total' },
              },
              {
                stepId: 'byPath',
                operationPath: '{$sourceDescriptions.clinic.url}#/paths/~1v1~1pets~1%7Bpet-id%7D/get',
                outputs: { petName: '$response.body#/name' },
              },
            ],
            outputs: {
              total: '$steps.callChild.outputs.total',
              petName: '$steps.byPath.outputs.petName',
            },
          },
          {
            workflowId: 'childFlow',
            steps: [
              {
                stepId: 'listProviders',
                operationId: '$sourceDescriptions.dotted.providers.list',
                outputs: { total: '$response.body#/total' },
              },
            ],
            outputs: {
              total: '$steps.listProviders.outputs.total',
            },
          },
        ],
      }

      const { node } = await adapterArazzo().parse({ type: 'data', data: arazzoDoc, root: tmpDir })

      expect(node.schemas.map((schema) => schema.name)).toEqual(
        expect.arrayContaining(['SharedPaging', 'ParentFlowInput_TagFilter', 'ParentFlowInput', 'ParentFlowOutput', 'ChildFlowInput', 'ChildFlowOutput']),
      )

      const parentOutput = ast.schema.narrow(
        node.schemas.find((schema) => schema.name === 'ParentFlowOutput')!,
        'object',
      )
      expect(parentOutput?.properties.map((prop) => ({ name: prop.name, type: prop.schema.type }))).toStrictEqual([
        { name: 'total', type: 'integer' },
        { name: 'petName', type: 'string' },
      ])

      const parentExt = node.operations[0]?.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
      expect(parentExt.steps[0]?.target).toMatchObject({ kind: 'workflow', workflowId: 'childFlow', arazzoSpecSlug: 'workflow' })
      expect(parentExt.steps[1]?.target).toMatchObject({ kind: 'http', operationId: 'RetrievePet', method: 'GET', path: '/v1/pets/{pet-id}' })
      const sharedPaging = node.schemas.find((schema) => schema.name === 'SharedPaging')
      expect(sharedPaging?.pointer).toBe('#/components/inputs/SharedPaging')
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('defaults unqualified workflowId locally even when sourceDescriptions[0] is arazzo, preserves actions/replacements, and flags duplicate sources', async () => {
    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-mixed-'))
    try {
      const subPath = path.join(tmpDir, 'ext.arazzo.yaml')
      writeFileSync(
        subPath,
        'arazzo: 1.0.0\ninfo: { title: Ext, version: 1.0.0 }\nsourceDescriptions: []\nworkflows:\n  - workflowId: extFlow\n    steps: []\n',
      )

      const doc = {
        arazzo: '1.1.0',
        info: { title: 'Mixed Defaults', version: '1.0.0' },
        sourceDescriptions: [
          { name: 'ext', url: './ext.arazzo.yaml', type: 'arazzo' },
          { name: 'clinic', url: clinicVisitsPath, type: 'openapi' },
          { name: 'clinic', url: clinicVisitsPath, type: 'unknownType' },
        ],
        workflows: [
          {
            workflowId: 'mainFlow',
            'x-rate-limit': 60,
            parameters: [{ name: 'X-Trace', in: 'header' as const, value: '1' }],
            successActions: [{ name: 'done', type: 'end' as const }],
            failureActions: [{ name: 'badWfGoto', type: 'goto' as const, stepId: 'missingStep' }],
            steps: [
              { stepId: 'callLocal', workflowId: 'localSub' },
              {
                stepId: 'openPet',
                operationId: 'RetrievePet',
                requestBody: { contentType: 'application/json', payload: {}, replacements: [{ target: '/name', value: 'Rex' }] },
              },
            ],
          },
          { workflowId: 'localSub', steps: [] },
        ],
        components: {
          inputs: {
            LocalSubInput: { type: 'object', properties: { flag: { type: 'boolean' } } },
          },
        },
      }

      const warnings: Array<string> = []
      const { node } = await Diagnostics.scope(
        (diagnostic) => warnings.push(diagnostic.message),
        () => adapterArazzo({ validate: true }).parse({ type: 'data', data: doc, root: tmpDir }),
      )

      const mainOp = node.operations[0]!
      expect(mainOp.extensions?.['x-rate-limit']).toBe(60)
      const mainExt = mainOp.extensions?.[ARAZZO_EXTENSION_KEY] as ResolvedWorkflowExtension
      expect(mainExt.steps[0]?.target).toMatchObject({ kind: 'workflow', workflowId: 'localSub', arazzoSpecSlug: 'workflow' })
      expect(mainExt.steps[1]?.target).toMatchObject({ kind: 'http', sourceName: 'clinic', operationId: 'RetrievePet' })
      expect(mainExt.steps[1]?.replacements).toStrictEqual([{ target: '/name', value: 'Rex' }])
      expect(mainExt.parameters).toHaveLength(1)
      expect(mainExt.successActions).toHaveLength(1)
      expect(mainExt.failureActions).toHaveLength(1)
      expect(node.schemas.map((s) => s.name)).toEqual(expect.arrayContaining(['LocalSubInput', 'LocalSubInput_2']))
      expect(warnings.some((m) => m.includes('Duplicate sourceDescriptions name "clinic"'))).toBe(true)
      expect(warnings.some((m) => m.includes('unsupported type "unknownType"'))).toBe(true)
      expect(warnings.some((m) => m.includes('missingStep'))).toBe(true)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('rejects circular intra-document workflows and circular arazzo sourceDescriptions', async () => {
    const adapter = adapterArazzo()
    const intraCycle = {
      arazzo: '1.0.0',
      info: { title: 'Cycle', version: '1.0.0' },
      sourceDescriptions: [],
      workflows: [
        { workflowId: 'flowA', steps: [{ stepId: 'callB', workflowId: 'flowB' }] },
        { workflowId: 'flowB', steps: [{ stepId: 'callA', workflowId: 'flowA' }] },
      ],
    }
    const intraErr = await Promise.resolve(adapter.parse({ type: 'data', data: intraCycle })).catch((e: unknown) => e)
    expect(Diagnostics.from(intraErr).code).toBe(Diagnostics.code.invalidSpec)

    const tmpDir = mkdtempSync(path.join(tmpdir(), 'arazzo-cycle-'))
    try {
      const aPath = path.join(tmpDir, 'a.arazzo.yaml')
      const bPath = path.join(tmpDir, 'b.arazzo.yaml')
      writeFileSync(
        aPath,
        `arazzo: 1.0.0\ninfo: { title: A, version: 1.0.0 }\nsourceDescriptions:\n  - { name: b, url: ./b.arazzo.yaml, type: arazzo }\nworkflows: []`,
      )
      writeFileSync(
        bPath,
        `arazzo: 1.0.0\ninfo: { title: B, version: 1.0.0 }\nsourceDescriptions:\n  - { name: a, url: ./a.arazzo.yaml, type: arazzo }\nworkflows: []`,
      )

      const fileErr = await Promise.resolve(adapter.parse({ type: 'path', path: aPath })).catch((e: unknown) => e)
      expect(Diagnostics.from(fileErr).code).toBe(Diagnostics.code.invalidSpec)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('flags invalid goto targets, missing step target, and dependsOn errors under validate', async () => {
    const missingTarget = {
      arazzo: '1.0.0',
      info: { title: 'Missing Target', version: '1.0.0' },
      sourceDescriptions: [],
      workflows: [{ workflowId: 'broken', steps: [{ stepId: 'noTarget' }] }],
    }
    const missingErr = await Promise.resolve(adapterArazzo().parse({ type: 'data', data: missingTarget })).catch((e: unknown) => e)
    expect(Diagnostics.from(missingErr).code).toBe(Diagnostics.code.invalidSpec)

    const warnings: Array<string> = []
    await Diagnostics.scope(
      (diagnostic) => warnings.push(diagnostic.message),
      () =>
        adapterArazzo({ validate: true }).parse({
          type: 'data',
          data: {
            arazzo: '1.0.0',
            info: { title: 'Invalid Refs', version: '1.0.0' },
            sourceDescriptions: [{ name: 'api', url: clinicVisitsPath, type: 'openapi' }],
            workflows: [
              {
                workflowId: 'flow',
                dependsOn: ['missingDep'],
                steps: [
                  {
                    stepId: 's1',
                    operationId: '$sourceDescriptions.api.RetrieveVisit',
                    onFailure: [{ name: 'badGoto', type: 'goto', stepId: 'unknownStep' }],
                  },
                ],
              },
            ],
          },
        }),
    )

    expect(warnings.some((msg) => msg.includes('missingDep'))).toBe(true)
    expect(warnings.some((msg) => msg.includes('unknownStep'))).toBe(true)
  })
})
