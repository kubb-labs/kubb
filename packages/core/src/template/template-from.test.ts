import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { type GenerationState, readResolver as readResolverIn, registerProvided } from './generation-state.ts'
import { Generation } from '../generate/generation.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { FileContext } from './template-file.ts'
import { type From, type FromResolver, resolveFrom } from './template-from.ts'
import type { Config } from '../config/config.ts'
import { Resolver } from '../resolver/resolver.ts'

type TestContext = FileContext & { generation: GenerationState }

const buildConfig = { plugins: [{ meta: { name: 'plugin-ts' } }, { meta: { name: 'plugin-zod' } }] } as unknown as Config
const point = ast.factory.createSchema({ type: 'object', name: 'Point', properties: [] })
const listPets = ast.factory.createOperation({ operationId: 'listPets', method: 'GET', path: '/pets', tags: ['pets'] })
const pointOperation = ast.factory.createOperation({ operationId: 'point', method: 'GET', path: '/point', tags: ['geo'] })
const adminOperation = ast.factory.createOperation({ operationId: 'listUsers', method: 'GET', path: '/users', tags: ['admin'] })

type TestResolver = Resolver & {
  response: { options(node: ast.OperationNode): string; description(node: ast.OperationNode): string }
  status(code: number): string
  tags(): Array<string>
  reserved: Array<string>
  lookup: Map<string, number>
  nested: { deep: { options(node: ast.OperationNode): string } }
}

const tsResolver = new Resolver({
  pluginName: 'plugin-ts',
  response: {
    options(node: ast.OperationNode) {
      return `${node.operationId}Options`
    },
    description: (node: ast.OperationNode) => `Lists ${node.operationId}.`,
  },
  status: (code: number) => `Status${code}`,
  tags: () => ['pets'],
  reserved: ['Pet'],
  nested: { deep: { options: (node: ast.OperationNode) => `${node.operationId}Deep` } },
} as never)
// Set after construction, as Resolver's own option handling flattens a Map passed in.
Object.assign(tsResolver, { lookup: new Map([['pets', 1]]) })

function createContext(): TestContext {
  const plugins: Record<string, unknown> = {
    'plugin-ts': { options: { output: { path: 'types', mode: 'directory' }, exclude: [{ type: 'tag', pattern: 'admin' }] } },
    'plugin-zod': { options: { output: { path: 'zod', mode: 'directory' } } },
  }
  const resolvers: Record<string, Resolver> = { 'plugin-ts': tsResolver, 'plugin-zod': new Resolver({ pluginName: 'plugin-zod' }) }
  return {
    config: { input: 'petStore.yaml', output: { path: 'src/gen' } } as unknown as Config,
    meta: {},
    generation: new Generation(buildConfig),
    schemas: [point],
    root: '/root/src/gen',
    plugin: { name: 'plugin-zod' },
    resolver: resolvers['plugin-zod'],
    options: { output: { path: 'zod', mode: 'directory' } },
    getResolver: (name: string) => resolvers[name]!,
    requirePlugin: (name: string) => {
      if (!plugins[name]) throw new Error(`Plugin "${name}" not found`)
      return plugins[name]
    },
  } as unknown as TestContext
}

function fromIn(ctx: TestContext, plugin?: string): Omit<From, 'resolver'> & { resolver: FromResolver<TestResolver> } {
  return resolveFrom({ generation: ctx.generation, ctx, source: plugin as never }) as never
}

function provideIn(
  ctx: TestContext,
  { plugin, resolver, priority, name = 'types' }: { plugin: string; resolver: () => Resolver; priority?: number | undefined; name?: string },
) {
  registerProvided({ generation: ctx.generation, plugin, name, resolver, priority })
}

function readResolver({ name, ctx }: { name: string; ctx: TestContext }): Resolver {
  return readResolverIn({ build: ctx.generation, name, requirePlugin: ctx.requirePlugin })
}

describe('from', () => {
  it('returns a schema name with its import from the target file', () => {
    const name = fromIn(createContext(), 'plugin-ts').resolver.name('Point')

    expect(String(name)).toBe('point')
    expect(name.import).toMatchObject({ names: [{ name: 'point' }], path: '/root/src/gen/types/point.ts' })
  })

  it("points an operation name at the target's operation file, with the Operation suffix", () => {
    const { resolver: types } = fromIn(createContext(), 'plugin-ts')

    expect(types.response.options(listPets).import?.path).toBe('/root/src/gen/types/listPets.ts')
    expect(types.response.options(pointOperation).import?.path).toBe('/root/src/gen/types/pointOperation.ts')
  })

  it('leaves out the import when the first argument names no generated file', () => {
    const { resolver: types } = fromIn(createContext(), 'plugin-ts')

    expect(types.status(200)).toMatchObject({ name: 'Status200', import: undefined })
    expect(types.name('Unknown').import).toBeUndefined()
    expect(types.response.description(listPets)).toMatchObject({ name: 'Lists listPets.', import: undefined })
  })

  it('keeps the import of a schema that the current plugin leaves out itself, in the folder its override sets', () => {
    const ctx = createContext()
    const rule = { type: 'schemaName', pattern: '^Point$' }
    const override = [{ ...rule, options: { output: { path: 'shared', mode: 'directory' } } }]
    const options = { output: { path: 'models', mode: 'directory' }, exclude: [rule], override }
    const leavesOutPoint = { ...ctx, requirePlugin: () => ({ options }) } as unknown as TestContext

    expect(fromIn(leavesOutPoint).resolver.name('Point').import?.path).toBe('/root/src/gen/shared/point.ts')
    expect(fromIn(leavesOutPoint, 'plugin-ts').resolver.name('Point').import).toBeUndefined()
  })

  it('wraps nested namespaces and returns non-string results, arrays and Maps as they are', () => {
    const { resolver: types } = fromIn(createContext(), 'plugin-ts')

    expect(types.nested.deep.options(listPets)).toMatchObject({ name: 'listPetsDeep', import: { path: '/root/src/gen/types/listPets.ts' } })
    expect(types.tags()).toStrictEqual(['pets'])
    expect(types.reserved).toStrictEqual(['Pet'])
    expect(types.lookup.get('pets')).toBe(1)
  })

  it('imports any name from the target file for a node', () => {
    const types = fromIn(createContext(), 'plugin-ts')

    expect(types.ref(listPets, 'ListPetsHeaders').import).toMatchObject({
      names: [{ name: 'ListPetsHeaders' }],
      path: '/root/src/gen/types/listPets.ts',
    })
    expect(types.ref(adminOperation, 'UsersHeaders').import).toBeUndefined()
  })

  it("follows the target's file name, without the Operation suffix when it has no schema template", () => {
    const hooks = new Resolver({
      pluginName: 'plugin-hooks',
      file: {
        name: (node, exportName) => (exportName?.includes('Suspense') ? `${(node as ast.OperationNode).operationId}Suspense` : undefined),
      },
    })
    const base = createContext()
    ;(base.generation.plugins as Map<string, unknown>).set('plugin-hooks', {
      resolver: hooks,
      templates: [{ name: 'hooks', kind: 'Operation', render: () => null }],
    })
    const ctx = {
      ...base,
      getResolver: (name: string) => (name === 'plugin-hooks' ? hooks : base.getResolver(name as never)),
      requirePlugin: (name: string) =>
        name === 'plugin-hooks' ? { options: { output: { path: 'hooks', mode: 'directory' } } } : base.requirePlugin(name as never),
    } as unknown as TestContext
    const own = fromIn(ctx, 'plugin-hooks')

    expect(own.ref(pointOperation, 'pointOptions').import?.path).toBe('/root/src/gen/hooks/point.ts')
    expect(own.ref(pointOperation, 'pointSuspenseOptions').import?.path).toBe('/root/src/gen/hooks/pointSuspense.ts')
  })

  it('reads a provided name from the provider with the highest priority', () => {
    const ctx = createContext()
    const zodTypes = new Resolver({ pluginName: 'plugin-zod' })
    provideIn(ctx, { plugin: 'plugin-zod', resolver: () => zodTypes, priority: -1 })
    provideIn(ctx, { plugin: 'plugin-ts', resolver: () => tsResolver })

    expect(fromIn(ctx, 'types').resolver.name('Point').import).toMatchObject({ path: '/root/src/gen/types/point.ts' })

    provideIn(ctx, { plugin: 'plugin-zod', resolver: () => zodTypes, priority: 1 })
    expect(fromIn(ctx, 'types').resolver.name('Point').import).toMatchObject({ path: '/root/src/gen/zod/point.ts' })
    expect(readResolver({ name: 'types', ctx })).toBe(zodTypes)
  })

  it('builds a provided resolver once and names its files with it', () => {
    const ctx = createContext()
    let calls = 0
    const zodTypes = new Resolver({ pluginName: 'plugin-zod', file: { name: () => 'types' } })
    provideIn(ctx, {
      plugin: 'plugin-zod',
      resolver: () => {
        calls++
        return zodTypes
      },
    })

    expect(fromIn(ctx, 'types').resolver.name('Point').import).toMatchObject({ path: '/root/src/gen/zod/types.ts' })
    expect(readResolver({ name: 'types', ctx })).toBe(readResolver({ name: 'types', ctx }))
    expect(calls).toBe(1)
  })

  it('rejects a provided name that a plugin in the config uses', () => {
    const provideTs = () => provideIn(createContext(), { plugin: 'plugin-zod', resolver: () => tsResolver, name: 'plugin-ts' })

    expect(provideTs).toThrow(expect.objectContaining({ diagnostic: expect.objectContaining({ code: Diagnostics.code.pluginFailed }) }))
  })
})
