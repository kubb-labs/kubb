import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { macroCamelCasePathParams } from './macroCamelCasePathParams.ts'

describe('macroCamelCasePathParams', () => {
  const parameter = (param: { name: string; in: ast.ParameterNode['in']; style?: ast.ParameterNode['style'] }) =>
    ast.factory.createParameter({ schema: ast.factory.createSchema({ type: 'string' }), required: param.in === 'path', ...param })

  it.each([
    {
      label: 'renames snake_case path parameters and their placeholders',
      path: '/pets/{pet_id}/photos/{photo_id}',
      parameters: [parameter({ name: 'pet_id', in: 'path' }), parameter({ name: 'photo_id', in: 'path' })],
      expected: { path: '/pets/{petId}/photos/{photoId}', names: ['petId', 'photoId'] },
    },
    {
      label: 'leaves a query parameter with a path parameter name alone',
      path: '/pets/{pet_id}',
      parameters: [parameter({ name: 'pet_id', in: 'path' }), parameter({ name: 'pet_id', in: 'query' })],
      expected: { path: '/pets/{petId}', names: ['petId', 'pet_id'] },
    },
    {
      label: 'keeps a path with a matrix parameter unchanged',
      path: '/pets/{pet_id}',
      parameters: [parameter({ name: 'pet_id', in: 'path', style: 'matrix' })],
      expected: { path: '/pets/{pet_id}', names: ['pet_id'] },
    },
    {
      label: 'keeps camelCase names as they are',
      path: '/pets/{petId}',
      parameters: [parameter({ name: 'petId', in: 'path' })],
      expected: { path: '/pets/{petId}', names: ['petId'] },
    },
  ])('$label', ({ path, parameters, expected }) => {
    const node = ast.macro.apply(ast.factory.createOperation({ operationId: 'op', method: 'GET', path, parameters }), [macroCamelCasePathParams])

    expect({ path: node.path, names: node.parameters.map((param) => param.name) }).toStrictEqual(expected)
  })
})
