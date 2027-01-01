import { isRecord, type PossiblePromise } from '@internals/utils'
import { ast, type FileNode, type Macro, type UserFileNode } from '@kubb/ast'
import {
  Diagnostics,
  type ExtensionMeta,
  type ExtensionSetup,
  type KubbPluginSetupContext,
  type PluginType as CorePluginType,
  type PluginVisitContext,
} from '@kubb/core'
import * as z from 'zod/mini'
import { toDotPath } from 'zod/v4/core'
import {
  readResolver,
  type RegisteredTemplate,
  registerMacros,
  registerPrinter,
  registerProvided,
  registerResolver,
  registerTemplates,
  slot,
} from './composables.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { ResolverPatch } from './resolver/types.ts'
import type { KitVisitContext, PluginType, PrinterFactory, ProvideName, ResolverOf, Template } from './types.ts'
import { toKitVisitContext } from './visitor.ts'

// Kit skips an entry that is `false`, `null` or `undefined`, so a condition fits, such as `[handlers && handlersOperations]`.
type Entry<T> = T | false | null | undefined

// A plugin type from core names no resolver and no printer, so it gets kit's defaults.
type KitPluginType<TFactory extends CorePluginType> = TFactory extends PluginType ? TFactory : TFactory & Pick<PluginType, 'resolver' | 'printer'>

// `ThisType` in a patch turns off the check that a value has one of its fields, so a list would fit too.
type NotList = { [Symbol.iterator]?: never }

/**
 * One entry in `provides`: the resolver other plugins read by the name of the entry.
 */
type ProvidedPart<TResolver = Resolver, TOwn = Resolver> = {
  /**
   * Takes the plugin's own resolver, the one its templates read as `ctx.resolver`, and returns the resolver to offer. Kit
   * calls it once per build, when a template first asks for the name.
   *
   * @example
   * `provides: { types: { resolver: (resolver) => resolver } }`
   */
  resolver: (resolver: TOwn) => TResolver
  /**
   * The highest priority wins. On a tie, the first provider stays.
   *
   * @default 0
   */
  priority?: number
}

type Parts<TFactory extends CorePluginType> = {
  /**
   * The resolved options templates read as `ctx.options`, merged onto the user's options.
   */
  options?: TFactory['resolvedOptions']
  /**
   * The plugin's resolver, such as `Resolver.merge(resolverZod, options.resolver)`, or a patch over the default resolver.
   */
  resolver?: Entry<(ResolverPatch<ResolverOf<TFactory>> | ResolverOf<TFactory>) & NotList>
  /**
   * Macros with the same `enforce` run in this order. `enforce: 'pre'` macros run first and `enforce: 'post'` macros run last.
   */
  macros?: Entry<ReadonlyArray<Entry<Macro>>>
  /**
   * Builds `ctx.printer` from the printer context, once per build and once per matching `override`.
   */
  printer?: Entry<PrinterFactory<KitPluginType<TFactory>>>
  /**
   * The templates that write the plugin's files, in this order.
   */
  templates?: Entry<ReadonlyArray<Entry<Template<KitPluginType<TFactory>>>>>
  /**
   * Resolvers other plugins read by a shared name, such as `ctx.from('types')`, without naming this plugin.
   *
   * @deprecated Let the plugin that reads the resolver pick the plugin, and pass its name to `ctx.from()`. Removed in Kubb v6.
   */
  provides?: Entry<{ [TName in ProvideName]?: Entry<ProvidedPart<Kubb.ProvideRegistry[TName], ResolverOf<TFactory>>> }>
  /**
   * Files to add as they are, such as a runtime copied from a template with `copy`.
   */
  files?: Entry<ReadonlyArray<Entry<UserFileNode>>>
  /**
   * Runs once, after every plugin finished its walk and before the files are written. Takes every file of the build and
   * returns the files to add, such as an index of what the other plugins wrote. A returned file merges into a file with
   * the same path. Needs Kubb 5.45.3 or later.
   *
   * @example
   * ```ts
   * finalize(files) {
   *   return [createIndexFile(files)]
   * }
   * ```
   */
  finalize?: Entry<Finalize<TFactory>>
}

type Finalize<TFactory extends CorePluginType = CorePluginType> = (
  files: ReadonlyArray<FileNode>,
  ctx: KitVisitContext<TFactory>,
) => PossiblePromise<ReadonlyArray<UserFileNode> | void>

type PartName = keyof Parts<CorePluginType>

/**
 * What `setup` of a plugin returns: its resolved options and everything it registers. Every part is optional, but `options`,
 * `templates` or `finalize` must be there. Without a return, the plugin keeps the user's options.
 *
 * @example
 * ```ts
 * setup({ output = { path: 'zod' }, resolver, macros }) {
 *   return {
 *     options: { output },
 *     resolver: Resolver.merge(resolverZod, resolver),
 *     macros,
 *     templates: [zodSchema, zodOperation],
 *   }
 * }
 * ```
 */
export type PluginParts<TFactory extends CorePluginType = CorePluginType> = Parts<TFactory> &
  (Required<Pick<Parts<TFactory>, 'options'>> | Required<Pick<Parts<TFactory>, 'templates'>> | Required<Pick<Parts<TFactory>, 'finalize'>>)

function isSkipped(value: unknown): value is false | null | undefined {
  return value === false || value === null || value === undefined
}

// A union with `false` would report every branch, and the author would not see which field is wrong.
function skippable<T extends z.ZodMiniType>(schema: T) {
  return z.pipe(
    // zod throws on a promise from a transform, so a forgotten `await` becomes `true`, which fits no part.
    z.transform((value: unknown): unknown => (isSkipped(value) ? undefined : value instanceof Promise || value)),
    z.optional(schema),
  )
}

function objectSchema(expected: string) {
  return z.custom(isRecord, expected)
}

function listSchema<T extends z.ZodMiniType>({ entry, expected }: { entry: T; expected: string }) {
  return z.array(skippable(entry), expected)
}

const functionSchema = z.custom((value) => typeof value === 'function', 'a function')

const templateSchema = z.looseObject(
  {
    kind: z.enum(['Schema', 'Operation', 'Operations'] satisfies Array<Template['kind']>, "'Schema', 'Operation' or 'Operations'"),
    render: functionSchema,
  },
  'a template',
)

const partShape = {
  options: skippable(objectSchema('an object')),
  resolver: skippable(objectSchema('one resolver, so merge a list with `Resolver.merge`')),
  macros: skippable(listSchema({ entry: objectSchema('a macro'), expected: 'a list of macros' })),
  printer: skippable(functionSchema),
  templates: skippable(listSchema({ entry: templateSchema, expected: 'a list of templates' })),
  provides: skippable(z.record(z.string(), skippable(z.looseObject({ resolver: functionSchema }, 'an object with a `resolver` function')), 'an object')),
  files: skippable(listSchema({ entry: objectSchema('a file'), expected: 'a list of files' })),
  finalize: skippable(functionSchema),
} satisfies Record<PartName, z.ZodMiniType>

const partsSchema = z.looseObject(partShape)

// Every part, in the order the docs and the messages list them.
const partNames = Object.keys(partShape) as Array<PartName>

function isPartName(key: string): key is PartName {
  return Object.hasOwn(partShape, key)
}

const partList = `The parts are ${partNames.map((name) => `\`${name}\``).join(', ')}.`

// Until v6, `setup` can also return the bare resolved options, and those can have an option named like a part.
function isPluginParts(returned: unknown): returned is PluginParts {
  return isRecord(returned) && ('options' in returned || 'templates' in returned || 'finalize' in returned) && Object.keys(returned).every(isPartName)
}

// TypeScript misses an unknown key in an inline `setup`, and in an untyped plugin also parts without `options`, `templates` or `finalize`.
function warnUnreadParts({ plugin, returned }: { plugin: string; returned: unknown }): void {
  if (!isRecord(returned)) return

  const keys = Object.keys(returned)
  const unknown = keys.filter((key) => !isPartName(key))
  const lacksOptions = keys.length > 0 && unknown.length === 0
  const hasTemplate = [returned.templates].flat().some((template) => templateSchema.safeParse(template).success)
  if (!lacksOptions && !isRecord(returned.options) && !hasTemplate) return

  const [found, help] = lacksOptions
    ? [
        `\`${keys.join('`, `')}\` without \`options\`, \`templates\` or \`finalize\``,
        'If they are parts, return `options: {}` beside them. If they are options, return them as `options`.',
      ]
    : [`\`${unknown.join('`, `')}\`, which is not a part`, partList]
  Diagnostics.report({
    code: Diagnostics.code.pluginWarning,
    severity: 'warning',
    plugin,
    message: `\`setup\` of "${plugin}" returned ${found}, so Kubb reads the whole object as the plugin's options.`,
    help,
  })
}

function assertParts({ plugin, parts }: { plugin: string; parts: PluginParts }): void {
  // Only the errors count. `registerParts` reads the parts from the returned object.
  const { error } = partsSchema.safeParse(parts)
  if (!error) return

  const problems = error.issues.map(({ path, message }) => `\`${toDotPath(path)}\` must be ${message}`)

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    plugin,
    message: `\`setup\` of "${plugin}" returned an object that Kubb cannot use: ${problems.join(', ')}.`,
    help: `${partList} If a value comes from an option in your config, correct it there.`,
  })
}

function present<T>(entries: Entry<ReadonlyArray<Entry<T>>>): Array<T> {
  return (entries || []).filter((entry): entry is T => !isSkipped(entry))
}

/**
 * Registers what `setup` of a plugin returned. Returns `false` for anything else, such as the bare resolved options.
 */
export function registerParts({ ctx, returned }: { ctx: KubbPluginSetupContext; returned: unknown }): boolean {
  const plugin = ctx.plugin.name
  if (!isPluginParts(returned)) {
    warnUnreadParts({ plugin, returned })
    return false
  }

  assertParts({ plugin, parts: returned })
  const { options, resolver, macros, printer, templates, provides, files, finalize } = returned

  if (resolver) registerResolver({ ctx, resolver })
  for (const [name, provided] of Object.entries<Entry<ProvidedPart>>(provides || {})) {
    if (!provided) continue
    registerProvided({ ctx, name, resolver: () => provided.resolver(readResolver({ name: plugin, memo: ctx.memo }) as Resolver), priority: provided.priority })
  }
  registerMacros({ ctx, macros: present(macros) })
  if (printer) registerPrinter({ ctx, printer })
  registerTemplates({ ctx, templates: present(templates).map(({ kind, render }) => ({ kind, render: render as RegisteredTemplate['render'] })) })
  for (const file of present(files)) ctx.injectFile(file)
  if (finalize) ctx.memo.set(slot.finalize(plugin), finalize)
  if (options) ctx.setOptions(options)

  return true
}

/**
 * Runs the `finalize` that `setup` of a plugin returned and merges the files it returns into the build. `ctx` is the
 * plugin's visit context, which a core before 5.45.0 does not pass to a listener.
 */
export async function runFinalize(ctx: PluginVisitContext | undefined): Promise<void> {
  const finalize = ctx?.memo.get(slot.finalize(ctx.plugin.name)) as Finalize | undefined
  if (!ctx || !finalize) return

  // The payload of `kubb:plugins:end` has the files from before its first listener ran. These are current, so a later
  // plugin sees what an earlier `finalize` added.
  const files = await Diagnostics.reportAs(ctx.plugin.name, () => finalize(ctx.driver.fileManager.files, toKitVisitContext(ctx)))
  if (files) await ctx.upsertFile(...files.map((file) => ast.factory.createFile(file)))
}

/**
 * The `setup` of an adapter. It takes the user's options and returns the resolved ones as `{ options }`, which
 * Kubb merges onto the user's options. Without a return, `parse` receives the user's options.
 */
export type OptionsSetup<TOptions extends object = object, TResolvedOptions extends object = TOptions> = (
  options: TOptions,
) => { options: TResolvedOptions } | void

/**
 * Turns the `setup` of an adapter, or of a deprecated parser, into the one core runs.
 */
export function toCoreSetup({
  kind,
  meta: { name },
  setup,
}: {
  kind: 'adapter' | 'parser'
  meta: ExtensionMeta
  setup: OptionsSetup | undefined
}): ExtensionSetup {
  return (options, kubb) => {
    const returned: unknown = setup?.(options)
    if (returned === undefined || returned === null) return
    if (isRecord(returned) && isRecord(returned.options) && Object.keys(returned).length === 1) return kubb.setOptions(returned.options)

    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `\`setup\` of the ${kind} "${name}" returned something other than \`{ options }\`.`,
      help: 'Return the resolved options as `{ options }`, or return nothing to keep the options of the user.',
    })
  }
}
