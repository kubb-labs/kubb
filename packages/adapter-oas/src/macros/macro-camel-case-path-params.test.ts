import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { macroCamelCasePathParams } from './macro-camel-case-path-params.ts'

describe('macroCamelCasePathParams', () => {
  const parameter = (param: { name: string; in: ast.ParameterNode['in'] }) =>
    ast.factory.createParameter({ schema: ast.factory.createSchema({ type: 'string' }), required: param.in === 'path', ...param })

  it('renames a path parameter and its placeholder, and leaves a query parameter with the same name alone', () => {
    const parameters = [parameter({ name: 'pet_id', in: 'path' }), parameter({ name: 'pet_id', in: 'query' })]
    const operation = ast.factory.createOperation({ operationId: 'op', method: 'GET', path: '/pets/{pet_id}', parameters })
    const node = ast.macro.apply(operation, [macroCamelCasePathParams])

    expect({ path: node.path, names: node.parameters.map((param) => param.name) }).toStrictEqual({ path: '/pets/{petId}', names: ['petId', 'pet_id'] })
  })
})
