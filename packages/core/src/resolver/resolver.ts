import path from 'node:path'
import { camelCase, createRenamer, memo, redactUrl } from '@internals/utils'
import { ast, type FileNode, type InputMeta, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import { getInputKind } from '../input/input.ts'
import type { MemoKey, MemoValue } from '../run/memo.ts'
import type { BannerMeta, Group, Output, PluginType } from '../plugin/plugin.ts'
import type { Config } from '../config/config.ts'
import {
  type ResolveBannerContext,
  type ResolveBannerFile,
  type ResolveFileOptions,
  type ResolveNameOptions,
  type ResolvePathOptions,
  type ResolverBuildOptions,
  type ResolverDefault,
  type ResolverFile,
  type ResolverFileParams,
  type ResolverFilePathParams,
  type ResolverInput,
  type ResolverPatch,
  resolverOptions,
} from './resolver-options.ts'
import { resolveOptions } from './filter-options.ts'

/**
 * Types a reusable resolver part, such as one namespace or a `file` rule, with `this` as the full resolver.
 *
 * @example
 * ```ts
 * export const resolverHook = defineResolver({
 *   hook: {
 *     name(node: ast.OperationNode): string {
 *       return this.name(`use ${node.operationId}`)
 *     },
 *   },
 * })
 * ```
 */
export function defineResolver<const T extends object>(part: T & ThisType<Resolver & T>): T {
  return part
}

/**
 * Whether `value` is an object that is not an array, such as a resolver namespace or a node.
 */
export function isNamespace(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** One segment of an array `resolveName` key, so a repeated key finds its name without building a string. */
type NameNode = { name?: string; next: Map<string | undefined, NameNode> }

const createNameNode = (): NameNode => ({ next: new Map() })

/**
 * Builds a nested file path from a dotted name.
 *
 * @example
 * ```ts
 * toFilePath('pet.petId') // 'pet/petId'
 * toFilePath('pet.petId', casing.pascal) // 'pet/PetId'
 * ```
 */
export function toFilePath(name: string, caseLast: (part: string) => string = camelCase): string {
  const parts = name.split(/\.(?=[a-zA-Z])/)
  return parts
    .map((part, index) => (index === parts.length - 1 ? caseLast(part) : camelCase(part)))
    .filter(Boolean)
    .join('/')
}

/** Throws `KUBB_PATH_TRAVERSAL` when `target` lies outside `parent`; `target === parent` stays allowed. */
function assertInside({ target, parent, message, help }: { target: string; parent: string; message: string; help: string }): void {
  const parentWithSep = parent.endsWith(path.sep) ? parent : `${parent}${path.sep}`
  if (target === parent || target.startsWith(parentWithSep)) return

  throw new Diagnostics.Error({
    code: Diagnostics.code.pathTraversal,
    severity: 'error',
    message,
    help,
    location: { kind: 'config' },
  })
}

/** Built-in `file.baseName`: casts the identifier with `toFilePath` and appends the extension. */
function toBaseName({ name, extname }: Pick<ResolverFileParams, 'name' | 'extname'>): FileNode['baseName'] {
  return `${toFilePath(name)}${extname}` as FileNode['baseName']
}

type FileRules = {
  baseName: (params: Pick<ResolverFileParams, 'name' | 'extname'>) => FileNode['baseName']
  // Replaces the built-in `output.path`/`group` layout.
  path?: ((params: ResolverFilePathParams) => string) | undefined
}

/**
 * Decides what a plugin's symbols and files are called. Build one with {@link createResolver}, and layer patches over it
 * with `Resolver.merge`.
 *
 * @example
 * ```ts
 * const resolver = Resolver.merge(resolverExample, { name: (name) => casing.pascal(`api ${name}`) })
 * resolver.name('pet') // 'ApiPet'
 * ```
 */
export class Resolver {
  readonly pluginName: string
  /** The built-in machinery, untouched by `name`/`file` overrides and built once since the walk reads it per node. */
  readonly default: ResolverDefault
  /**
   * How this plugin names a node's file, from `options.file.name`, so readers in other plugins find the same file.
   */
  readonly fileName: (node: SchemaNode | OperationNode, exportName?: string) => string | undefined
  #options: ResolverBuildOptions
  #memo = memo.create<string, unknown>()
  #names = { renamer: createRenamer(), strings: memo.create<string, string>(), arrays: createNameNode() }
  #fileNames = { renamer: createRenamer(), strings: memo.create<string, string>(), arrays: createNameNode() }
  #outputDirs = memo.create<Output, Map<string, string>>({ weak: true })
  #tagParents = new Map<string, string>()
  // `options.file.baseName` and `options.file.path`, bound to the resolver so they can reach `this`.
  #fileRules: FileRules

  constructor(options: ResolverBuildOptions) {
    this.pluginName = options.pluginName
    this.#options = options
    this.#fileRules = { baseName: options.file?.baseName?.bind(this) ?? toBaseName, path: options.file?.path?.bind(this) }
    const fileName = options.file?.name
    this.fileName = (node, exportName) => fileName?.call(this, node, exportName)
    this.default = {
      name: camelCase,
      options: resolveOptions,
      path: this.#resolvePath.bind(this),
      file: (fileOptions) => this.#resolveFile({ options: fileOptions, rules: { baseName: toBaseName } }),
      banner: this.#resolveBanner.bind(this),
      footer: this.#resolveFooter.bind(this),
    }
    this.#apply(options)
  }

  /**
   * Exposes the raw build options so `Resolver.merge` can read them across `@kubb/kit` copies.
   */
  get [resolverOptions](): ResolverBuildOptions {
    return this.#options
  }

  name(name: string): string {
    return this.default.name(name)
  }

  /** Returns what `compute` produced the first time this build asked for `key`. */
  memo<TKey extends MemoKey, TValue extends MemoValue<TKey>>(key: TKey, compute: () => TValue): TValue {
    return memo(this.#memo, key, compute) as TValue
  }

  /** Reserves emitted identifiers before allocating other declarations. */
  reserveNames(names: Iterable<string>): void {
    for (const name of names) this.#names.renamer.reserve({ name })
  }

  setTags(tags: InputMeta['tags']): void {
    this.#tagParents.clear()
    for (const { name, parent } of tags ?? []) if (parent) this.#tagParents.set(name, parent)
  }

  /** Returns the same name for repeated declaration keys. */
  resolveName({ key, name, normalize, scope = 'name' }: ResolveNameOptions): string {
    const store = scope === 'file' ? this.#fileNames : this.#names
    const allocate = () => store.renamer.assign({ name, ...(normalize ? { emits: normalize } : {}) })
    if (typeof key === 'string') return memo(store.strings, key, allocate)

    const node = key.reduce((parent, segment) => memo(parent.next, segment, createNameNode), store.arrays)
    node.name ??= allocate()
    return node.name
  }

  file(options: ResolveFileOptions): FileNode {
    return this.#resolveFile({ options, rules: this.#fileRules })
  }

  /**
   * Folds each `override` over `base`, left to right, and returns a new resolver with helpers re-bound. Skips `null` and
   * `undefined`, such as an option the user did not set.
   *
   * @example
   * `Resolver.merge(resolverZod, options.resolver)`
   */
  static merge<T extends Resolver>(base: T, ...overrides: Array<ResolverInput<T> | Resolver | null | undefined>): T {
    const merged = (overrides as Array<ResolverPatch | Resolver | null | undefined>).reduce<Record<string, unknown>>(
      (acc, override) => {
        if (!override) return acc
        // A JavaScript config can still pass the list that v5 took.
        if (Array.isArray(override)) {
          throw new Diagnostics.Error({
            code: Diagnostics.code.invalidPluginOptions,
            severity: 'error',
            message: `The resolver of "${base.pluginName}" got a list to merge.`,
            help: 'Pass one resolver: `Resolver.merge(...list)`. Import `Resolver` from `kubb/kit`.',
            location: { kind: 'config' },
            plugin: base.pluginName,
          })
        }
        const patch = resolverOptions in override ? override[resolverOptions] : override
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined) continue
          const current = acc[key]
          acc[key] = isNamespace(value) && isNamespace(current) ? { ...current, ...value } : value
        }
        return acc
      },
      { ...base[resolverOptions] },
    )
    return new Resolver(merged as ResolverBuildOptions) as T
  }

  /** Binds each entry of `options` onto the resolver, so `this.name`, `this.default`, and `this.file` resolve there for top-level helpers and namespace methods alike. */
  #apply(options: ResolverBuildOptions): void {
    const root = this as Resolver & Record<string, unknown>
    const bind = (value: unknown) => (typeof value === 'function' ? value.bind(root) : value)

    for (const [key, value] of Object.entries(options)) {
      // `file` drives file naming through `#baseName`, not a top-level method, so it must not be
      // assigned here (it would shadow the `file` method with a plain `{ name }` object).
      if (key === 'pluginName' || key === 'default' || key === 'file' || key === 'shared' || value === undefined) continue
      root[key] = isNamespace(value) ? Object.fromEntries(Object.entries(value).map(([method, member]) => [method, bind(member)])) : bind(value)
    }
  }

  /** The folder a group puts a file in, relative to the output directory. */
  groupDir(group: Group, groupValue: string): string {
    if (group.name) return group.name({ group: groupValue })
    if (group.type === 'tag') {
      const chain = [groupValue]
      // A `parent` loop stops at the first tag seen twice.
      for (let parent = this.#tagParents.get(groupValue); parent && !chain.includes(parent); parent = this.#tagParents.get(parent)) chain.unshift(parent)
      return path.join(...chain.map((tag) => camelCase(tag)))
    }
    const segment = groupValue.split('/').filter((part) => part !== '' && part !== '.' && part !== '..')[0]
    return segment ? camelCase(segment) : ''
  }

  /** `mode: 'file'` (default) resolves directly to `output.path`. */
  #resolvePath({ baseName, tag, path: groupPath, root, output, group }: ResolvePathOptions): string {
    const outputDir = memo(
      memo(this.#outputDirs, output, () => new Map<string, string>()),
      root,
      () => path.resolve(root, output.path),
    )
    if (output.mode !== 'directory') {
      return outputDir
    }

    // A file without the value its group needs (an SDK class per tag, grouped by path) is not grouped.
    const groupValue = group?.type === 'path' ? groupPath : tag
    const result = group && groupValue ? path.resolve(outputDir, this.groupDir(group, groupValue), baseName) : path.resolve(outputDir, baseName)

    assertInside({
      target: result,
      parent: outputDir,
      message: `Resolved path "${result}" is outside the output directory "${outputDir}".`,
      help: 'This can stem from a path traversal in the OpenAPI specification or a misconfigured `group.name` function. Keep generated paths within the output directory.',
    })

    return result
  }

  /** Resolves a resolver-supplied full path (`file.path`) against `root`, bypassing `output.path` and `group`. */
  #resolveOverridePath(filePath: string, root: string): string {
    const resolved = path.resolve(root, filePath)
    assertInside({
      target: resolved,
      parent: root,
      message: `Resolved path "${resolved}" is outside the output directory "${root}".`,
      help: 'A resolver `file.path` must return a path inside the output directory (`config.output.path`).',
    })

    return resolved
  }

  /** The absolute path `#resolveFile` places a file at. */
  #resolveFilePath({ options, rules }: { options: ResolveFileOptions; rules: FileRules }): string {
    const { name, extname, tag, path: groupPath, root: outputRoot, output, group } = options
    // A shared schema's file and every import of it move under `shared.path`. Operation files carry a `tag` or `path`, so they stay.
    // A file-mode plugin or a custom `file.path` writes outside the plugin layout, so it shares none.
    const shared = this.#options.shared
    const root = shared && output.mode === 'directory' && !rules.path && !tag && !groupPath && shared.schemas.includes(name) ? shared.path : outputRoot
    const baseName = rules.baseName({ name, extname })
    return rules.path
      ? this.#resolveOverridePath(rules.path({ baseName, output }), root)
      : this.#resolvePath({ baseName, tag, path: groupPath, root, output, group })
  }

  /** Builds a `FileNode`. */
  #resolveFile({ options, rules }: { options: ResolveFileOptions; rules: FileRules }): FileNode {
    const filePath = this.#resolveFilePath({ options, rules })

    return ast.factory.createFile({
      path: filePath,
      baseName: path.basename(filePath) as `${string}.${string}`,
      meta: {
        pluginName: this.pluginName,
      },
      sources: [],
      imports: [],
      exports: [],
    })
  }

  /** The per-file fields default to empty or `false`, so a banner function can read them for a caller that passes no file. */
  static #buildBannerMeta(meta: InputMeta | undefined, file: ResolveBannerFile | undefined): BannerMeta {
    return {
      ...meta,
      filePath: file?.path ?? '',
      baseName: file?.baseName ?? '',
      isBarrel: file?.isBarrel ?? false,
    }
  }

  /** Resolves a user-configured banner/footer value. */
  static #resolveUserText(
    value: string | ((meta: BannerMeta) => string) | undefined,
    meta: InputMeta | undefined,
    file: ResolveBannerFile | undefined,
  ): string | undefined {
    if (typeof value === 'function') return value(Resolver.#buildBannerMeta(meta, file))
    if (typeof value === 'string') return value
    return undefined
  }

  static #buildDefaultBanner({ title, version, config }: { title?: string | undefined; version?: string | undefined; config: Config }): string {
    const lines = ['/**', '* Generated by Kubb (https://kubb.dev/).', '* Do not edit manually.']

    if (config.output.defaultBanner !== 'simple') {
      const input = config.input
      const source =
        typeof input === 'string' ? (getInputKind(input) === 'inline' ? 'text content' : path.basename(redactUrl(input))) : input ? 'text content' : ''

      if (source) lines.push(`* Source: ${source}`)
      if (title) lines.push(`* Title: ${title}`)
      if (version) lines.push(`* Version: ${version}`)
    }

    return `${lines.join('\n')}\n*/\n`
  }

  /** A user-supplied `output.banner` overrides the default Kubb notice. */
  #resolveBanner(meta: InputMeta | undefined, { output, config, file }: ResolveBannerContext): string | null {
    const userBanner = Resolver.#resolveUserText(output?.banner, meta, file)
    if (userBanner !== undefined) return userBanner

    if (config.output.defaultBanner === false) return null

    return Resolver.#buildDefaultBanner({ title: meta?.title, version: meta?.version, config })
  }

  #resolveFooter(meta: InputMeta | undefined, { output, file }: ResolveBannerContext): string | null {
    return Resolver.#resolveUserText(output?.footer, meta, file) ?? null
  }
}

/** The plugin-specific resolver fields handed to `createResolver`. */
export type ResolverOptions<T extends PluginType> = Omit<T['resolver'], keyof Resolver> & {
  pluginName: T['name']
  name?: T['resolver']['name']
  file?: ResolverFile
} & ThisType<T['resolver']>

/**
 * Creates a plugin resolver, the object that decides what every generated symbol and file path is called.
 *
 * @example
 * ```ts
 * type ResolverExample = Resolver & { schema: { typeName(name: string): string } }
 *
 * export const resolverExample = createResolver<PluginType<'plugin-example', object, object, ResolverExample>>({
 *   pluginName: 'plugin-example',
 *   name: casing.pascal,
 *   schema: {
 *     typeName(name) {
 *       return `${this.name(name)}Type`
 *     },
 *   },
 * })
 * ```
 */
export function createResolver<T extends PluginType>(options: ResolverOptions<T>): T['resolver'] {
  return new Resolver(options as unknown as ResolverBuildOptions) as T['resolver']
}
