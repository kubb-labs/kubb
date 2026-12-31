import { ast } from '@kubb/ast'
import { createKubb, Diagnostics, type GenerateResult, type Plugin, type PluginParts, type PluginType, type Template } from '@kubb/core'
import { defineExtension } from './extension/define-extension.ts'

/**
 * What {@link renderTemplate} renders a template with: the spec as nodes, and the parts the plugin's `setup` would return.
 */
export type RenderTemplateOptions<TOptions extends PluginType = PluginType> = Pick<PluginParts<TOptions>, 'options' | 'resolver' | 'macros' | 'printer'> & {
  /**
   * The schemas of the spec. A `'Schema'` template renders each one.
   */
  schemas?: Array<ast.SchemaNode> | undefined
  /**
   * The operations of the spec. An `'Operation'` template renders each one, an `'Operations'` template all of them at once.
   */
  operations?: Array<ast.OperationNode> | undefined
  /**
   * The document metadata the template reads as `ctx.meta`.
   */
  meta?: ast.InputMeta | undefined
  /**
   * Other plugins the template reads, such as with `ctx.from('plugin-ts')`. Their files are in the result too.
   */
  plugins?: Array<Plugin> | undefined
  /**
   * The name of the plugin the template belongs to.
   *
   * @default 'plugin-test'
   */
  name?: string | undefined
}

/**
 * Renders one template the way a generation does, without a spec file and without writing to disk. Each file in the result
 * has its printed `text`, without the default banner. It works in any test runner, and throws the first error the template reports.
 *
 * @example
 * ```ts
 * const pet = ast.factory.createSchema({ type: 'string', name: 'Pet' })
 * const { files } = await renderTemplate(schemaNames, { schemas: [pet] })
 *
 * expect(files[0]?.text).toContain("export const name = 'Pet'")
 * ```
 */
export async function renderTemplate<TOptions extends PluginType = PluginType>(
  template: Template<TOptions>,
  { schemas = [], operations = [], meta = {}, plugins = [], name = 'plugin-test', ...parts }: RenderTemplateOptions<TOptions> = {},
): Promise<GenerateResult> {
  const plugin = defineExtension<TOptions>({ kind: 'plugin', meta: { name }, setup: () => ({ ...parts, templates: [template] }) })
  const node = ast.factory.createInput({ schemas, operations, meta })

  const result = await createKubb({
    input: {},
    output: { path: 'gen', write: false, defaultBanner: false },
    adapter: { name: 'test', meta: { name: 'test' }, options: {}, parse: async () => ({ node, document: null }), validate: async () => {} },
    plugins: [...plugins, plugin()],
  }).generate({ throwOnError: false })

  const [error] = Diagnostics.errors(result.diagnostics)
  if (error) throw new Diagnostics.Error(error)

  return result
}
