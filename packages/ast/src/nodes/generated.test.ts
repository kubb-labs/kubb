import { readFileSync } from 'node:fs'
import type { ValueOf } from '@internals/utils'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { outputPath, render } from '../../scripts/generate.ts'
import schema from '../../schema.json'
import type { nodeKinds } from '../constants.ts'
import type { NodeKind } from './generated.ts'
import {
  createArrowFunction,
  createBreak,
  createConst,
  createExport,
  createFile,
  createFunction,
  createImport,
  createJsx,
  createSource,
  createText,
  createType,
} from './index.ts'

const ajv = new Ajv2020({ allErrors: false })
ajv.addKeyword('tsType')
ajv.addKeyword('tsGenerics')
ajv.addSchema(schema)

function problems(node: unknown): string {
  const validate = ajv.getSchema(schema.$id)!
  return validate(JSON.parse(JSON.stringify(node))) ? '' : ajv.errorsText(validate.errors, { separator: '\n' })
}

describe('generated.ts', () => {
  it('is what scripts/generate.ts writes from schema.json', async () => {
    expect(readFileSync(outputPath, 'utf8')).toBe(await render())
  })

  it('has a nodeKinds entry for every NodeKind', () => {
    expectTypeOf<ValueOf<typeof nodeKinds>>().toEqualTypeOf<NodeKind>()
  })
})

describe('schema.json', () => {
  it('accepts the nodes the code factories build', () => {
    const nodes = [
      createText('return pet'),
      createJsx('<>{pet}</>'),
      createBreak(),
      createConst({ name: 'pet', export: true, type: 'Pet', asConst: true, JSDoc: { comments: ['@description A pet'] }, nodes: [createText('{}')] }),
      createType({ name: 'Pet', export: true, syntax: 'interface', nodes: [createText('{ id: number }')] }),
      createFunction({ name: 'getPet', async: true, generics: ['T'], params: 'id: string', returnType: 'Pet', nodes: [createBreak()] }),
      createArrowFunction({ name: 'getPet', singleLine: true, nodes: [createText('pet')] }),
    ]

    expect(nodes.map(problems).filter(Boolean)).toEqual([])
  })

  it('accepts a file with its sources, imports, and exports', () => {
    const file = createFile({
      baseName: 'pet.ts',
      path: 'src/pet.ts',
      banner: '// banner',
      meta: { pluginName: 'plugin-ts' },
      sources: [createSource({ name: 'Pet', export: true, space: 'type', nodes: [createType({ name: 'Pet', nodes: [createText('{}')] })] })],
      imports: [
        createImport({ names: [{ name: 'z' }, { name: 'ZodType', space: 'type' }], path: 'zod' }),
        createImport({ name: ['legacy'], path: './legacy' }),
      ],
      exports: [createExport({ names: [{ name: '*', alias: 'models' }], path: './models' })],
    })

    expect(problems(file)).toBe('')
  })

  it('rejects a node with a kind it does not define', () => {
    expect(problems({ kind: 'Comment', value: 'nope' })).not.toBe('')
  })
})
