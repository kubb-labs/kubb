import type { PossiblePromise } from '@internals/utils'
import { ast, type FileNode, type Macro, type OperationNode, type OperationsNode, type SchemaNode } from '@kubb/ast'
import { camelCase as camel, pascalCase as pascal, type RendererFactory } from '@kubb/core'
import { definePrinter } from './authoring.ts'
import { addTemplates, kitContext, type RegisteredTemplate, slot } from './composables.ts'
import { macroDedupeUnion } from './macros/macroDedupeUnion.ts'
import type { PluginType, TemplateContext, TemplateResult } from './types.ts'

/** @deprecated Use `casing.camel`. Removed in Kubb v6. */
export const camelCase = camel

/** @deprecated Use `casing.pascal`. Removed in Kubb v6. */
export const pascalCase = pascal

/** @deprecated Use `ast.ref.getName`. Removed in Kubb v6. */
export const extractRefName = ast.ref.getName

/** @deprecated Use `ast.ref.mergeSchema`. Removed in Kubb v6. */
export const syncSchemaRef = ast.ref.mergeSchema

/** @deprecated Use `ast.schema.is(node, 'string')`. Removed in Kubb v6. */
export const isStringType = (node: ast.SchemaNode): boolean => ast.schema.is(node, 'string')

/**
 * The name `macroDedupeUnion` had before 5.16. Kept so a plugin built against an older `@kubb/kit` keeps running.
 *
 * @deprecated Use `macroDedupeUnion`. Removed in Kubb v6.
 */
export const macroSimplifyUnion = macroDedupeUnion

/** @deprecated Use `definePrinter`. Removed in Kubb v6. */
export const createPrinter = definePrinter

/**
 * @deprecated Use `TemplateContext` instead.
 */
export type GeneratorContext<TOptions extends PluginType = PluginType> = TemplateContext<TOptions>

/**
 * Declares a named generator unit that walks the AST and emits files.
 *
 * `schema` runs for each schema node and `operation` for each operation node. `operations` runs
 * once after every operation node is walked. JSX elements render with `jsxRenderer` unless `renderer` says otherwise.
 * Return a `FileNode` or `Array<FileNode>` directly, or call `ctx.upsertFile()` manually and return `null` to
 * bypass rendering.
 *
 * `match`, `schema`, `operation` and `operations` run with the generator context as `this`, as `ctx`
 * and as `useKubb()`, so composables such as `useConfig()` work in them.
 *
 * @note Generators are consumed by plugins and registered with the `addGenerator()` composable in `setup` or `kubb:plugin:setup`.
 *
 * @example
 * ```ts
 * import { defineGenerator } from '@kubb/kit'
 *
 * export const typeGenerator = defineGenerator({
 *   name: 'typescript',
 *   schema(node, ctx) {
 *     const { adapter, resolver, root, options } = ctx
 *     return <File ...><Type node={node} resolver={resolver} /></File>
 *   },
 * })
 * ```
 * @deprecated Use {@link Template} with `defineTemplate` and `addTemplate`. Removed in Kubb v6.
 */
export type Generator<TOptions extends PluginType = PluginType, TElement = unknown> = {
  /** Used in diagnostic messages and debug output. */
  name: string
  /** Renderer factory for the elements the generator returns. Leave it unset to render JSX with `jsxRenderer`, or set `null` for a generator that only returns files. */
  renderer?: RendererFactory<TElement> | null
  /** Checked before `schema` or `operation` runs for a node. Returning `false` skips that node. It does not gate `operations`. */
  match?: (node: SchemaNode | OperationNode, ctx: TemplateContext<TOptions>) => PossiblePromise<boolean>
  /** Called for each schema node in the AST walk, with the per-node options in `ctx.options`. */
  schema?: (node: SchemaNode, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  /** Called for each operation node in the AST walk, with the per-node options in `ctx.options`. */
  operation?: (node: OperationNode, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  /** Called once after all operations have been walked, with the plugin-level options in `ctx.options`. */
  operations?: (nodes: Array<OperationNode>, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  // ThisType instead of a `this` parameter, so a direct `generator.schema(node, ctx)` call still compiles.
} & ThisType<TemplateContext<TOptions>>

/**
 * Types a generator for a plugin. Register it in `setup` with `addGenerator`.
 * @deprecated Use `defineTemplate`. Removed in Kubb v6.
 */
export function defineGenerator<TOptions extends PluginType = PluginType, TElement = unknown>(
  generator: Generator<TOptions, TElement>,
): Generator<TOptions, TElement> {
  return generator
}

// One template per handler. `match` gates `schema` and `operation`, not `operations`, as it did for generators.
function fromGenerator(generator: Generator): Array<RegisteredTemplate> {
  const { name, renderer, match, schema, operation, operations } = generator
  const matched =
    (handler: (node: never, ctx: TemplateContext) => TemplateResult) =>
    async (node: SchemaNode | OperationNode, ctx: TemplateContext): Promise<unknown> =>
      !match || (await match.call(ctx, node, ctx)) ? handler.call(ctx, node as never, ctx) : null
  const templates: Array<RegisteredTemplate> = []
  if (schema) templates.push({ name, renderer, kind: 'Schema', render: matched(schema) as RegisteredTemplate['render'] })
  if (operation) templates.push({ name, renderer, kind: 'Operation', render: matched(operation) as RegisteredTemplate['render'] })
  if (operations) templates.push({ name, renderer, kind: 'Operations', render: (node, ctx) => operations.call(ctx, (node as OperationsNode).operations, ctx) })
  return templates
}

/**
 * Registers generators on the plugin being set up.
 * @deprecated Use `defineTemplate` and `addTemplate`. Removed in Kubb v6.
 *
 * @example
 * `addGenerator(typeGenerator, enumGenerator)`
 */
export function addGenerator<TFactory extends PluginType = PluginType, TElement = unknown>(...generators: Array<Generator<TFactory, TElement>>): void {
  const ctx = kitContext('addGenerator')
  addTemplates(ctx.plugin.name, ctx.memo, (generators as Array<Generator>).flatMap(fromGenerator))
}

/**
 * Replaces the macros of the plugin being set up.
 *
 * @deprecated Use `addMacro(...macros)`, and pass the user's `macros` option to it yourself. `addMacro` adds to the macros registered so far, where `setMacros` replaces them. Removed in Kubb v6.
 */
export function setMacros(macros: ReadonlyArray<Macro>): void {
  const ctx = kitContext('setMacros')
  ctx.memo.set(slot.macros(ctx.plugin.name), [...macros])
}
