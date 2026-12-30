import type { PluginType, Template, TemplateOf } from './types.ts'

/**
 * Defines a template for one node `kind`. `render` gets that node, typed by `kind`. Return it in `templates` from the
 * plugin's `setup`.
 *
 * @example
 * ```ts
 * export const schemaNames = defineTemplate({
 *   kind: 'Schema',
 *   render(node, ctx) {
 *     if (!node.name) return null
 *     const line = `export const name = ${text.quote(node.name)}`
 *     const sources = [ast.factory.createSource({ nodes: [ast.factory.createText(line)] })]
 *     return ast.factory.createFile({ ...ctx.file(node), sources })
 *   },
 * })
 * ```
 */
export function defineTemplate<TOptions extends PluginType = PluginType, TElement = unknown>(
  template: TemplateOf<'Schema', TOptions, TElement>,
): TemplateOf<'Schema', TOptions, TElement>
export function defineTemplate<TOptions extends PluginType = PluginType, TElement = unknown>(
  template: TemplateOf<'Operation', TOptions, TElement>,
): TemplateOf<'Operation', TOptions, TElement>
export function defineTemplate<TOptions extends PluginType = PluginType, TElement = unknown>(
  template: TemplateOf<'Operations', TOptions, TElement>,
): TemplateOf<'Operations', TOptions, TElement>
export function defineTemplate(template: Template): Template {
  return template
}
