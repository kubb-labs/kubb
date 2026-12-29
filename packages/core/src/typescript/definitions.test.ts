import { ast, type FileNode } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { createDefinitions } from './definitions.ts'

const { createFile, createImport, createSource, createText, createType } = ast.factory
const typeSource = (name: string, body: string) => createSource({ name, space: 'type', nodes: [createType({ name, nodes: [createText(body)] })] })

const pet = createFile({
  baseName: 'Pet.ts',
  path: '/gen/models/Pet.ts',
  inline: true,
  sources: [typeSource('Pet', '{ id: number }')],
})
const order = createFile({
  baseName: 'Order.ts',
  path: '/gen/models/Order.ts',
  inline: true,
  imports: [createImport({ names: [{ name: 'Pet', space: 'type' }], path: '/gen/models/Pet.ts' })],
  sources: [typeSource('Order', '{ pet: Pet }'), typeSource('Pet', 'string')],
})
const client = createFile({
  baseName: 'order.ts',
  path: '/gen/clients/order.ts',
  imports: [
    createImport({ names: [{ name: 'Order', alias: 'OrderType', space: 'type' }], path: '/gen/models/Order.ts' }),
    createImport({ names: [{ name: 'client' }], path: '@kubb/client' }),
  ],
  sources: [],
})
const virtual = new Map<string, FileNode>([pet, order].map((file) => [file.path, file]))

describe('Definitions', () => {
  it('resolves an aliased import to the definition it names', () => {
    expect(createDefinitions({ virtual, lang: 'ts' }).resolve({ file: client, name: 'OrderType' })).toMatchObject({ name: 'Order', body: '{ pet: Pet }' })
  })

  it('resolves nothing for a name imported from a file that is not virtual', () => {
    expect(createDefinitions({ virtual, lang: 'ts' }).resolve({ file: client, name: 'client' })).toBeUndefined()
  })

  it('lets a virtual file own declaration win over a name it imports', () => {
    expect(createDefinitions({ virtual, lang: 'ts' }).resolve({ file: order, name: 'Pet' })).toMatchObject({ file: order, body: 'string' })
  })

  it('reads a fragment once and keeps its references, imports and unresolved names', () => {
    const definitions = createDefinitions({ virtual, lang: 'ts' })
    const fragment = definitions.fragment({ file: client, text: 'Promise<OrderType> | client', kind: 'type' })

    expect(definitions.fragment({ file: client, text: 'Promise<OrderType> | client', kind: 'type' })).toBe(fragment)
    expect(fragment.references.map((definition) => definition?.name)).toStrictEqual([undefined, 'Order', undefined])
    expect(fragment.imports.map((imp) => imp.path)).toStrictEqual(['@kubb/client'])
    expect(fragment.unresolved).toStrictEqual(['Promise'])
  })
})
