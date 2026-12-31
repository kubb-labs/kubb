import { isRecord, type PossiblePromise } from '@internals/utils'
import type { FileNode, Macro, UserFileNode } from '@kubb/ast'
import * as z from 'zod/mini'
import { toDotPath } from 'zod/v4/core'
import type { Adapter } from './adapter.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { PluginType, PrinterFactory, ProvideName, ResolverOf, Template, TemplateContext } from './plugin.ts'
import type { Resolver } from '../resolver/resolver.ts'
import type { ResolverPatch } from '../resolver/resolver-options.ts'

// Kubb skips an entry that is `false`, `null` or `undefined`, so a condition fits, such as `[handlers && handlersOperations]`.
type Entry<T> = T | false | null | undefined

// `ThisType` in a patch turns off the check that a value has one of its fields, so a list would fit too.
type NotList = { [Symbol.iterator]?: never }

/**
 * One entry in `provides`: the resolver other plugins read by the name of the entry.
 */
export type ProvidedPart<TResolver = Resolver, TOwn = Resolver> = {
  /**
   * Takes the plugin's own resolver, the one its templates read as `ctx.resolver`, and returns the resolver to offer. Kubb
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
  priority?: number | undefined
}

export type Parts<TFactory extends PluginType> = {
  /**
   * The resolved options templates read as `ctx.options`, merged onto the user's options.
   */
  options?: TFactory['resolvedOptions'] | undefined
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
  printer?: Entry<PrinterFactory<TFactory>>
  /**
   * The templates that write the plugin's files, in this order.
   */
  templates?: Entry<ReadonlyArray<Entry<Template<TFactory>>>>
  /**
   * Resolvers other plugins read by a shared name, such as `ctx.from('types')`, without naming this plugin.
   */
  // oxlint-disable-next-line typescript/no-generated-empty-object-type -- `Kubb.ProvideRegistry` has no entries until a plugin adds one.
  provides?: Entry<{ [TName in ProvideName]?: Entry<ProvidedPart<Kubb.ProvideRegistry[TName], ResolverOf<TFactory>>> }>
  /**
   * Files to add as they are, such as a runtime copied from a template with `copy`.
   */
  files?: Entry<ReadonlyArray<Entry<UserFileNode>>>
  /**
   * Runs once, after every plugin finished its walk and before the files are written. Takes every file of the build and
   * returns the files to add, such as an index of what the other plugins wrote. A returned file merges into a file with
   * the same path.
   *
   * @example
   * ```ts
   * finalize(files) {
   *   return [createIndexFile(files)]
   * }
   * ```
   */
  finalize?: Entry<(files: ReadonlyArray<FileNode>, ctx: FinalizeContext<TFactory>) => PossiblePromise<ReadonlyArray<UserFileNode> | void>>
}

/**
 * The context `finalize` gets: the {@link TemplateContext}, where `adapter` is `undefined` in a config without an adapter.
 */
export type FinalizeContext<TFactory extends PluginType = PluginType> = Omit<TemplateContext<TFactory>, 'adapter'> & {
  /** The configured adapter, or `undefined` in a config without one. */
  adapter: Adapter | undefined
}

type PartName = keyof Parts<PluginType>

/**
 * What `setup` of a plugin returns: its resolved options and everything it registers. Every part is optional, but `options`,
 * `templates`, `files` or `finalize` must be there. Without a return, the plugin keeps the user's options.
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
export type PluginParts<TFactory extends PluginType = PluginType> = Parts<TFactory> &
  (
    | Required<Pick<Parts<TFactory>, 'options'>>
    | Required<Pick<Parts<TFactory>, 'templates'>>
    | Required<Pick<Parts<TFactory>, 'files'>>
    | Required<Pick<Parts<TFactory>, 'finalize'>>
  )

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

const partList = `The parts are ${partNames.map((name) => `\`${name}\``).join(', ')}.`

// TypeScript misses an unknown key in an inline `setup`, and in an untyped plugin also parts without `options`, `templates`, `files` or `finalize`.
function shapeProblem(returned: unknown): string | undefined {
  if (!isRecord(returned)) return 'it is not an object'
  const unknown = Object.keys(returned).filter((key) => !Object.hasOwn(partShape, key))
  if (unknown.length) return `\`${unknown.join('`, `')}\` is not a part`
  if (!('options' in returned) && !('templates' in returned) && !('files' in returned) && !('finalize' in returned)) {
    return 'it has no `options`, `templates`, `files` or `finalize`'
  }

  return undefined
}

/**
 * Checks what `setup` of a plugin returned, the one check of the plugin contract. Throws `KUBB_INVALID_PLUGIN_OPTIONS`
 * for anything but {@link PluginParts}. Nothing returned gives no parts.
 */
export function toParts({ plugin, returned }: { plugin: string; returned: unknown }): Parts<PluginType> {
  if (returned === undefined || returned === null) return {}
  const shape = shapeProblem(returned)
  // Only the errors count. `setupPlugins` reads the parts from the returned object.
  const { error } = shape ? {} : partsSchema.safeParse(returned)
  if (!shape && !error) return returned

  const problems = shape ? [shape] : (error?.issues ?? []).map(({ path, message }) => `\`${toDotPath(path)}\` must be ${message}`)

  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    plugin,
    message: `\`setup\` of "${plugin}" returned an object that Kubb cannot use: ${problems.join(', ')}.`,
    help: `${partList} Return resolved options as \`options\`. If a value comes from an option in your config, correct it there.`,
  })
}

/** The entries of a part without the skipped ones. */
export function present<T>(entries: Entry<ReadonlyArray<Entry<T>>>): Array<T> {
  return (entries || []).filter((entry): entry is T => !isSkipped(entry))
}
