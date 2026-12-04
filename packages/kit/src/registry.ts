import type { Node } from '@kubb/ast'
import type { Memo, RendererFactory } from '@kubb/core'
import type { TemplateContext, TemplateKind, TemplateNode, TemplateResult, TemplateVariant } from './types.ts'

/**
 * Every memo slot kit keeps. Per plugin under `<plugin>:<slot>`, `provided` for a shared name under `kit:provide:<name>`,
 * and the build-wide `fromSchemas` and `schemaPaths` (per file extension).
 */
export const slot = {
  kit: (name: string) => `${name}:kit`,
  templates: (name: string) => `${name}:templates`,
  resolver: (name: string) => `${name}:resolver`,
  macros: (name: string) => `${name}:macros`,
  printer: (name: string) => `${name}:printer`,
  visit: (name: string) => `${name}:visit`,
  variantNames: (name: string) => `${name}:variantNames`,
  provided: (name: string) => `kit:provide:${name}`,
  fromSchemas: 'kit:from:schemas',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const

/** A template as kit stores it, with the name diagnostics show. */
export type RegisteredTemplate = {
  name: string
  kind: TemplateKind
  render: (node: TemplateNode[TemplateKind], ctx: TemplateContext) => TemplateResult
  variants?: Record<string, TemplateVariant>
  renderer?: RendererFactory | null
}

/** The registered templates of a plugin. */
export function templatesOf(memo: Pick<Memo, 'get'>, pluginName: string): Array<RegisteredTemplate> {
  return (memo.get(slot.templates(pluginName)) as Array<RegisteredTemplate> | undefined) ?? []
}

/** The variants `template` declares for `node` whose function returns `true` for the node's `options`. */
export function templateVariants(template: RegisteredTemplate, node: Node, options: unknown): Array<string> {
  if (template.kind !== node.kind) return []
  type Props = Parameters<TemplateVariant>[0]
  // A template of the node's kind gets that kind of node.
  const props: Props = { node: node as Props['node'], options: options as Props['options'] }
  return Object.entries(template.variants ?? {}).flatMap(([name, matches]) => (matches(props) ? [name] : []))
}

/**
 * The variants the templates of a plugin declare for `node`, or `undefined` outside a build or before the plugin
 * registers its templates, when kit cannot tell.
 */
export function declaredVariants(memo: Pick<Memo, 'get'> | undefined, pluginName: string, node: Node, options: unknown): Array<string> | undefined {
  const templates = memo ? templatesOf(memo, pluginName) : []
  if (templates.length === 0) return undefined
  return templates.flatMap((template) => templateVariants(template, node, options))
}
