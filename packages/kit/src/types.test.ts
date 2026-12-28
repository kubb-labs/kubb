import type { FileNode, OperationNode, OperationsNode } from '@kubb/ast'
import { describe, expectTypeOf, it } from 'vitest'
import type { from, getResolver, provide } from './deprecated.ts'
import type { defineExtension } from './extension.ts'
import type { RefName } from './from.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { defineTemplate } from './template.ts'
import type { TemplateContext, PluginType, PrinterContext, Template, TemplateNode } from './types.ts'

type Options = { output?: string }
type MyResolver = Resolver & { custom(): string }
type MyPrinter = { print(): string }

describe('PluginType', () => {
  it('defaults the resolver to kit Resolver', () => {
    type Plugin = PluginType<'plugin-a', Options>

    expectTypeOf<Plugin['resolver']>().toEqualTypeOf<Resolver>()
  })

  it('types ctx.resolver and ctx.printer from the 4th and 5th arguments', () => {
    type Plugin = PluginType<'plugin-a', Options, Options, MyResolver, MyPrinter>

    expectTypeOf<TemplateContext<Plugin>['resolver']>().toEqualTypeOf<MyResolver>()
    expectTypeOf<TemplateContext<Plugin>['printer']>().toEqualTypeOf<MyPrinter>()
  })
})

type TypesResolver = Resolver & {
  response: { options(node: OperationNode): string; label(): string | null }
  tags(): Array<string>
  lookup: Map<string, string>
}

type ResolvedOptions = { enum: 'asConst' | 'literal' }

// Test-only names. They join the registries for the whole typecheck program.
declare global {
  namespace Kubb {
    interface PluginRegistry {
      'plugin-types-test': PluginType<'plugin-types-test', object, ResolvedOptions, TypesResolver>
    }
    interface ProvideRegistry {
      'types-test': TypesResolver
    }
  }
}

describe('from', () => {
  type FromTypes = ReturnType<typeof from<'plugin-types-test'>>['resolver']

  it('returns a RefName for each string a resolver member returns', () => {
    expectTypeOf<ReturnType<FromTypes['response']['options']>>().toEqualTypeOf<RefName>()
    expectTypeOf<ReturnType<FromTypes['response']['label']>>().toEqualTypeOf<RefName | null>()
  })

  it('keeps arrays, Maps and other results as they are', () => {
    expectTypeOf<ReturnType<FromTypes['tags']>>().toEqualTypeOf<Array<string>>()
    expectTypeOf<FromTypes['lookup']>().toEqualTypeOf<Map<string, string>>()
  })

  it('types a provided name by its provider and no source as a plain resolver', () => {
    expectTypeOf<ReturnType<typeof from<'types-test'>>['resolver']>().toEqualTypeOf<FromTypes>()
    expectTypeOf<ReturnType<typeof from<never>>['resolver']['name']>().toEqualTypeOf<(name: string) => RefName>()
  })

  it("types ctx.from() without a source as the current plugin's resolver", () => {
    const ctx = {} as TemplateContext<Kubb.PluginRegistry['plugin-types-test']>
    const printerContext = {} as PrinterContext<Kubb.PluginRegistry['plugin-types-test']>
    expectTypeOf<ReturnType<typeof ctx.from<never>>['resolver']>().toEqualTypeOf<FromTypes>()
    expectTypeOf(printerContext.from).toEqualTypeOf(ctx.from)
    // The type `definePrinter` options use for it.
    expectTypeOf(printerContext.from).toExtend<PrinterContext['from']>()
  })

  it('types options by the plugin, and leaves those of a provided name untyped', () => {
    const ctx = {} as TemplateContext<Kubb.PluginRegistry['plugin-types-test']>
    expectTypeOf<ReturnType<ReturnType<typeof from<'plugin-types-test'>>['options']>>().toEqualTypeOf<ResolvedOptions | null>()
    expectTypeOf<ReturnType<ReturnType<typeof ctx.from<never>>['options']>>().toEqualTypeOf<ResolvedOptions | null>()
    expectTypeOf<ReturnType<ReturnType<typeof from<'types-test'>>['options']>>().toEqualTypeOf<object | null>()
  })

  it('types getResolver by the plugin or provided name', () => {
    expectTypeOf<ReturnType<typeof getResolver<'types-test'>>>().toEqualTypeOf<TypesResolver>()
  })

  it('takes only a factory of the provided type in provide', () => {
    expectTypeOf<Parameters<typeof provide<'types-test'>>[1]>().toEqualTypeOf<() => TypesResolver>()
  })
})

describe('Template', () => {
  it('types the node render gets from kind', () => {
    expectTypeOf<Parameters<Extract<Template, { kind: 'Schema' }>['render']>[0]>().toEqualTypeOf<TemplateNode['Schema']>()
    expectTypeOf<Parameters<Extract<Template, { kind: 'Operations' }>['render']>[0]>().toEqualTypeOf<OperationsNode>()
  })

  it("keeps the kind, so a template can call another template's render", () => {
    const check = (define: typeof defineTemplate) => {
      const schema = define({ kind: 'Schema', render: () => null })
      return define({ kind: 'Schema', render: (node, ctx) => schema.render(node, ctx) })
    }
    expectTypeOf<ReturnType<typeof check>['kind']>().toEqualTypeOf<'Schema'>()
  })

  it('rejects a render that reads a field its kind does not have', () => {
    const check = (define: typeof defineTemplate) =>
      define({
        kind: 'Operation',
        // @ts-expect-error an operation node has no `type`
        render: (node) => (node.type ? null : null),
      })
    expectTypeOf(check).toBeFunction()
  })
})

describe('hooks of a plugin', () => {
  it('types ctx.getResolver by the plugin or provided name in every hook', () => {
    const check = (define: typeof defineExtension) =>
      define({
        kind: 'plugin',
        meta: { name: 'plugin-types-test' },
        hooks: {
          'kubb:plugin:visit:schema'(_node, ctx) {
            expectTypeOf(ctx.getResolver('plugin-types-test')).toEqualTypeOf<TypesResolver>()
            expectTypeOf(ctx.getResolver('types-test')).toEqualTypeOf<TypesResolver>()
          },
          'kubb:plugins:end'({ files }, ctx) {
            expectTypeOf(files).toEqualTypeOf<ReadonlyArray<FileNode>>()
            expectTypeOf(ctx.getResolver('plugin-types-test')).toEqualTypeOf<TypesResolver>()
          },
        },
      })
    expectTypeOf(check).toBeFunction()
  })
})

describe('setup of a plugin', () => {
  it('types the returned parts by the plugin, and reports a mistake in them', () => {
    const check = (define: typeof defineExtension) => {
      const meta = { name: 'plugin-types-test' } as const
      type Types = Kubb.PluginRegistry['plugin-types-test']
      const resolver = { tags: () => ['pet'] }

      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'literal' }, resolver, templates: [false] }) })
      define<Types>({ kind: 'plugin', meta, setup: () => ({ enum: 'literal' }) })
      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'literal' }, provides: { 'types-test': { resolver: (own) => own } } }) })
      // @ts-expect-error `enum` has no such value
      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'const' } }) })
      // @ts-expect-error `tags` returns an array
      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'literal' }, resolver: { tags: () => 'pet' } }) })
      // @ts-expect-error `resolver` is one resolver
      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'literal' }, resolver: [resolver] }) })
      // @ts-expect-error `macros` is a list
      define<Types>({ kind: 'plugin', meta, setup: () => ({ options: { enum: 'literal' }, macros: {} }) })
      // @ts-expect-error a part needs `options` or `templates` beside it
      define<Types>({ kind: 'plugin', meta, setup: () => ({ resolver }) })
    }
    expectTypeOf(check).toBeFunction()
  })
})
