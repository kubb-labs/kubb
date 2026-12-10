import { basename, dirname, resolve } from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import { defineExtension } from '@kubb/core'
import type { Adapter as KubbAdapter, AdapterParseOptions, AdapterParseResult, AdapterValidateOptions } from '@kubb/core'
import { ast, Diagnostics } from '@kubb/kit'
import type { AdapterSource, Harness } from '@kubb/kit'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { DEFAULT_ADAPTER_ARAZZO_OPTIONS } from './constants.ts'
import { loadArazzoSource, recordSource, resolveDescriptionTarget, resolveTextDocument, urlRegExp } from './load.ts'
import type { AdapterArazzo, AdapterArazzoResolvedOptions, ArazzoDocument, ParsedArazzoBundle } from './types.ts'
import { resolveBundleWorkflows, type SpecIssue } from './workflow.ts'

let cachedOasLocate: KubbAdapter['locate'] | undefined
const locate: NonNullable<KubbAdapter['locate']> = (source, location) => {
  cachedOasLocate ??= adapterOas().locate
  return cachedOasLocate?.(source, location)
}

/**
 * The `name` of `@kubb/adapter-arazzo`, used to identify this adapter in a Kubb config.
 */
export const adapterArazzoName = 'arazzo' satisfies AdapterArazzo['name']

type InputCacheEntry = {
  promise: Promise<ast.InputNode>
  sources: Array<string>
  document: ArazzoDocument | null
  harness?: Harness
}

function stripArazzoSlug(filePath: string): string {
  const name = urlRegExp.test(filePath) ? basename(new URL(filePath).pathname) : basename(filePath)
  return name.replace(/\.arazzo\.(ya?ml|json)$/i, '').replace(/\.(ya?ml|json)$/i, '') || 'workflow'
}

function stripOasSlug(filePath: string): string {
  const name = urlRegExp.test(filePath) ? basename(new URL(filePath).pathname) : basename(filePath)
  return name.replace(/\.(ya?ml|json)$/i, '') || 'openapi'
}

function pickExtensions(source: object | null | undefined): Record<string, unknown> | undefined {
  if (!source) return undefined
  const keys = Object.keys(source).filter((key) => key.startsWith('x-'))
  if (!keys.length) return undefined
  return Object.fromEntries(keys.map((key) => [key, (source as Record<string, unknown>)[key]]))
}

function reportSpecIssues(issues: ReadonlyArray<SpecIssue>, { throwOnError }: { throwOnError?: boolean } = {}): void {
  if (issues.length === 0) return

  if (throwOnError) {
    const first = issues[0]!
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidSpec,
      severity: 'error',
      message: first.message,
      help: first.help,
      location: { kind: 'document', pointer: first.pointer },
    })
  }

  for (const issue of issues) {
    Diagnostics.report({
      code: Diagnostics.code.invalidSpec,
      severity: 'warning',
      message: issue.message,
      help: issue.help,
      location: { kind: 'document', pointer: issue.pointer },
    })
  }
}

type CachedOasEntry = {
  input: ast.InputNode
  sources: Array<string>
}

type CachedArazzoEntry = {
  bundle: ParsedArazzoBundle
  sources: Array<string>
}

type LoadContext = {
  options: AdapterArazzoResolvedOptions
  sources: Array<string>
  harness?: Harness
  signal?: AbortSignal
  oasCache: Map<string, Promise<CachedOasEntry>>
  arazzoCache: Map<string, Promise<CachedArazzoEntry>>
  visiting: ReadonlySet<string>
  issuesOut: Array<SpecIssue>
}

function parseOpenApiSource(resolvedTarget: string, parentLocation: string | undefined, refPointer: string, ctx: LoadContext): Promise<CachedOasEntry> {
  const existing = ctx.oasCache.get(resolvedTarget)
  if (existing) return existing

  const promise = (async (): Promise<CachedOasEntry> => {
    const localSources: Array<string> = []
    const subAdapter = adapterOas({
      validate: ctx.options.validate,
      discriminator: ctx.options.discriminator,
      enums: ctx.options.enums,
      enumSuffix: ctx.options.enumSuffix,
      dateType: ctx.options.dateType,
      integerType: ctx.options.integerType,
      unknownType: ctx.options.unknownType,
      emptySchemaType: ctx.options.emptySchemaType,
    })

    let parsedOas: AdapterParseResult<unknown>
    if (urlRegExp.test(resolvedTarget)) {
      parsedOas = await subAdapter.parse({ type: 'path', path: resolvedTarget }, { signal: ctx.signal, harness: ctx.harness })
      for (const src of parsedOas.sources ?? [resolvedTarget]) recordSource(localSources, src)
    } else {
      recordSource(localSources, resolvedTarget)
      const rawOasDoc = await resolveTextDocument({
        target: resolvedTarget,
        parentLocation,
        isRef: true,
        refPointer,
        harness: ctx.harness,
        signal: ctx.signal,
      })
      parsedOas = await subAdapter.parse({ type: 'data', data: rawOasDoc, root: dirname(resolvedTarget) }, { signal: ctx.signal, harness: ctx.harness })
      for (const src of parsedOas.sources ?? []) recordSource(localSources, src)
    }

    await subAdapter.settle?.()
    return { input: parsedOas.node, sources: localSources }
  })().catch((error: unknown) => {
    ctx.oasCache.delete(resolvedTarget)
    throw error
  })

  ctx.oasCache.set(resolvedTarget, promise)
  return promise
}

type DescriptionEntryResult =
  | { kind: 'openapi'; name: string; slug: string; url: string; entry: CachedOasEntry }
  | { kind: 'arazzo'; name: string; slug: string; entry: CachedArazzoEntry }

async function resolveBundleSources(
  doc: ArazzoDocument,
  baseLocation: string,
  parentLocation: string | undefined,
  ctx: LoadContext,
): Promise<{
  oasSources: Map<string, { slug: string; url: string; input: ast.InputNode }>
  subArazzoSources: Map<string, { slug: string; bundle: ParsedArazzoBundle }>
}> {
  const results = await Promise.all(
    (doc.sourceDescriptions ?? []).map(async (desc, descIndex): Promise<DescriptionEntryResult | undefined> => {
      ctx.signal?.throwIfAborted()
      const resolvedTarget = resolveDescriptionTarget(baseLocation, desc.url)
      const refPointer = `#/sourceDescriptions/${descIndex}`

      if (desc.type === 'openapi') {
        const entry = await parseOpenApiSource(resolvedTarget, parentLocation, refPointer, ctx)
        return { kind: 'openapi', name: desc.name, slug: stripOasSlug(resolvedTarget), url: desc.url, entry }
      }

      if (desc.type === 'arazzo') {
        const entry = await loadArazzoBundle({
          ...ctx,
          source: { type: 'path', path: resolvedTarget },
          isRef: true,
          refPointer,
          parentLocation,
        })
        return { kind: 'arazzo', name: desc.name, slug: stripArazzoSlug(resolvedTarget), entry }
      }

      return undefined
    }),
  )

  const oasSources = new Map<string, { slug: string; url: string; input: ast.InputNode }>()
  const subArazzoSources = new Map<string, { slug: string; bundle: ParsedArazzoBundle }>()
  for (const item of results) {
    if (!item) continue
    for (const src of item.entry.sources) recordSource(ctx.sources, src)
    if (item.kind === 'openapi') {
      oasSources.set(item.name, { slug: item.slug, url: item.url, input: item.entry.input })
    } else {
      subArazzoSources.set(item.name, { slug: item.slug, bundle: item.entry.bundle })
    }
  }

  return { oasSources, subArazzoSources }
}

async function resolveLoadedArazzoBundle({
  doc,
  baseLocation,
  cacheKey,
  isRemote,
  sourceType,
  ctx,
}: {
  doc: ArazzoDocument
  baseLocation: string
  cacheKey: string | undefined
  isRemote: boolean
  sourceType: AdapterSource['type']
  ctx: LoadContext
}): Promise<CachedArazzoEntry> {
  const arazzoSpecSlug = sourceType === 'path' && cacheKey ? stripArazzoSlug(cacheKey) : 'workflow'
  const remoteParent = isRemote ? cacheKey : undefined
  const childVisiting = cacheKey ? new Set([...ctx.visiting, cacheKey]) : ctx.visiting
  const localSources: Array<string> = []
  const localCtx: LoadContext = { ...ctx, sources: localSources, visiting: childVisiting }

  const { oasSources, subArazzoSources } = await resolveBundleSources(doc, baseLocation, remoteParent, localCtx)
  const { schemas, operations, workflowOutputSchemas, issues } = await resolveBundleWorkflows({
    doc,
    arazzoSpecSlug,
    options: ctx.options,
    oasSources,
    subArazzoSources,
    signal: ctx.signal,
  })
  ctx.issuesOut.push(...issues)

  const rootExtensions = pickExtensions(doc)
  const inputNode = ast.factory.createInput({
    meta: {
      title: doc.info.title,
      version: doc.info.version,
      ...(doc.info.summary !== undefined && { summary: doc.info.summary }),
      ...(doc.info.description !== undefined && { description: doc.info.description }),
      ...(rootExtensions && { extensions: rootExtensions }),
    },
    schemas,
    operations,
  })

  return { bundle: { doc, inputNode, workflowOutputSchemas }, sources: localSources }
}

async function loadArazzoBundle({
  source,
  isRef,
  refPointer,
  parentLocation,
  ...ctx
}: LoadContext & {
  source: AdapterSource
  isRef: boolean
  refPointer?: string
  parentLocation?: string
}): Promise<CachedArazzoEntry> {
  const selfSources: Array<string> = []
  const loaded = await loadArazzoSource({ source, sources: selfSources, isRef, refPointer, parentLocation, harness: ctx.harness, signal: ctx.signal })

  if (source.type === 'path' && loaded.cacheKey) {
    const cacheKey = loaded.cacheKey
    if (ctx.visiting.has(cacheKey)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidSpec,
        severity: 'error',
        message: `Circular Arazzo \`sourceDescriptions\` reference at ${cacheKey}.`,
        help: 'Remove the recursive `arazzo` reference between workflow files.',
        location: { kind: 'document', pointer: '#/sourceDescriptions' },
      })
    }

    const existing = ctx.arazzoCache.get(cacheKey)
    if (existing) {
      const resolved = await existing
      return { bundle: resolved.bundle, sources: [...selfSources, ...resolved.sources] }
    }

    const promise = resolveLoadedArazzoBundle({
      doc: loaded.doc,
      baseLocation: loaded.baseLocation,
      cacheKey,
      isRemote: loaded.isRemote,
      sourceType: source.type,
      ctx,
    }).catch((error: unknown) => {
      ctx.arazzoCache.delete(cacheKey)
      throw error
    })

    ctx.arazzoCache.set(cacheKey, promise)
    const resolved = await promise
    return { bundle: resolved.bundle, sources: [...selfSources, ...resolved.sources] }
  }

  const resolved = await resolveLoadedArazzoBundle({
    doc: loaded.doc,
    baseLocation: loaded.baseLocation,
    cacheKey: loaded.cacheKey,
    isRemote: loaded.isRemote,
    sourceType: source.type,
    ctx,
  })
  return { bundle: resolved.bundle, sources: [...selfSources, ...resolved.sources] }
}

class Adapter {
  readonly locate = locate
  readonly #options: AdapterArazzoResolvedOptions
  #document: ArazzoDocument | null = null
  #sources: Array<string> = []
  readonly #inputCache = new WeakMap<AdapterSource, InputCacheEntry>()

  constructor(options: AdapterArazzoResolvedOptions) {
    this.#options = options
  }

  /**
   * @deprecated Read `document` from the result of `parse`. Removed in Kubb v6.
   */
  get document(): ArazzoDocument | null {
    return this.#document
  }

  /**
   * @deprecated Read `sources` from the result of `parse`. Removed in Kubb v6.
   */
  get sources(): Array<string> {
    return this.#sources
  }

  validate = async (input: string, options?: AdapterValidateOptions): Promise<void> => {
    const target = urlRegExp.test(input) ? input : resolve(input)
    const issues: Array<SpecIssue> = []
    await loadArazzoBundle({
      source: { type: 'path', path: target },
      options: this.#options,
      sources: [],
      isRef: false,
      harness: options?.harness,
      oasCache: new Map(),
      arazzoCache: new Map(),
      visiting: new Set(),
      issuesOut: issues,
    })
    reportSpecIssues(issues, { throwOnError: options?.throwOnError })
  }

  parse = async (source: AdapterSource, options?: AdapterParseOptions): Promise<AdapterParseResult<ArazzoDocument>> => {
    const entry = this.#start(source, options)
    const node = await entry.promise
    return { node, document: entry.document, sources: entry.sources }
  }

  #start(source: AdapterSource, { signal, harness }: AdapterParseOptions = {}): InputCacheEntry {
    signal?.throwIfAborted()
    const cached = this.#cached({ source, harness })
    if (cached) {
      this.#sources = cached.sources
      this.#document = cached.document
      return cached
    }

    const readSources: Array<string> = []
    this.#sources = readSources
    const entry: Omit<InputCacheEntry, 'promise'> = { sources: readSources, document: null, harness }

    const promise = (async () => {
      const issues: Array<SpecIssue> = []
      const { bundle, sources } = await loadArazzoBundle({
        source,
        options: this.#options,
        sources: readSources,
        isRef: false,
        harness,
        signal,
        oasCache: new Map(),
        arazzoCache: new Map(),
        visiting: new Set(),
        issuesOut: issues,
      })
      signal?.throwIfAborted()
      for (const src of sources) recordSource(readSources, src)
      if (this.#options.validate) {
        reportSpecIssues(issues)
      }
      entry.document = bundle.doc
      this.#document = bundle.doc
      return bundle.inputNode
    })().catch((error: unknown) => {
      if (signal?.aborted) this.#inputCache.delete(source)
      throw error
    })

    const started = Object.assign(entry, { promise })
    this.#inputCache.set(source, started)
    return started
  }

  #cached({ source, harness }: { source: AdapterSource } & Pick<AdapterParseOptions, 'harness'>): InputCacheEntry | undefined {
    const cached = this.#inputCache.get(source)
    return cached?.harness === harness ? cached : undefined
  }
}

/**
 * Kubb adapter for Arazzo 1.0 and 1.1 workflow specifications. Reads an Arazzo document
 * from a local file, URL, inline string, or parsed object, resolves referenced OpenAPI
 * descriptions and sub-workflows, and converts workflow inputs, outputs, and steps into
 * Kubb's universal AST.
 *
 * @example
 * ```ts
 * import { defineConfig } from 'kubb'
 * import { adapterArazzo } from '@kubb/adapter-arazzo'
 * import { pluginTs } from '@kubb/plugin-ts'
 *
 * export default defineConfig({
 *   input: './workflows.arazzo.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterArazzo(),
 *   plugins: [pluginTs()],
 * })
 * ```
 */
export const adapterArazzo = defineExtension<AdapterArazzo>({
  kind: 'adapter',
  meta: { name: adapterArazzoName, version, compatibility, issues: 'https://github.com/kubb-labs/kubb/issues' },
  setup: ({
    validate = DEFAULT_ADAPTER_ARAZZO_OPTIONS.validate,
    discriminator = DEFAULT_ADAPTER_ARAZZO_OPTIONS.discriminator,
    enums = DEFAULT_ADAPTER_ARAZZO_OPTIONS.enums,
    enumSuffix = DEFAULT_ADAPTER_ARAZZO_OPTIONS.enumSuffix,
    dateType = DEFAULT_ADAPTER_ARAZZO_OPTIONS.dateType,
    integerType = DEFAULT_ADAPTER_ARAZZO_OPTIONS.integerType,
    unknownType = DEFAULT_ADAPTER_ARAZZO_OPTIONS.unknownType,
    emptySchemaType,
  } = {}) => ({
    validate,
    discriminator,
    enums,
    enumSuffix,
    dateType,
    integerType,
    unknownType,
    emptySchemaType: emptySchemaType ?? unknownType,
  }),
  build: (options) => new Adapter(options),
})
