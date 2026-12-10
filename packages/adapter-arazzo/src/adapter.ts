import { basename, dirname, resolve } from 'node:path'
import { urlRegExp } from '@internals/utils'
import { adapterOas } from '@kubb/adapter-oas'
import { defineExtension } from '@kubb/core'
import type { Adapter as KubbAdapter, AdapterParseOptions, AdapterParseResult, AdapterValidateOptions } from '@kubb/core'
import { ast, Diagnostics } from '@kubb/kit'
import type { AdapterSource, Harness } from '@kubb/kit'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'
import { DEFAULT_ADAPTER_ARAZZO_OPTIONS } from './constants.ts'
import { createOasSubAdapter } from './inputs.ts'
import { loadArazzoSource, pickExtensions, recordSource, resolveDescriptionTarget, resolveTextDocument } from './load.ts'
import type { AdapterArazzo, AdapterArazzoResolvedOptions, ArazzoDocument, ParsedArazzoBundle } from './types.ts'
import { collectPreLoadIssues, validateBundleWorkflows, type OasSourceEntry, type SpecIssue, type SubArazzoSourceEntry } from './validate.ts'
import { resolveBundleWorkflows } from './workflow.ts'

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

function reportSpecIssues(issues: ReadonlyArray<SpecIssue>, { throwOnError }: { throwOnError?: boolean } = {}): void {
  if (issues.length === 0) return

  if (throwOnError) {
    const first = issues.find((issue) => issue.pointer) ?? issues[0]!
    const message = issues.length === 1 ? first.message : issues.map((issue) => issue.message).join('\n')
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidSpec,
      severity: 'error',
      message,
      help: issues.length === 1 ? first.help : 'Fix each problem listed in the spec, then validate again.',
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
  oasSchemaAdapter?: ReturnType<typeof adapterOas>
  sources: Array<string>
  harness?: Harness
  signal?: AbortSignal
  validateSpecs: boolean
  validateOnly?: boolean
  rootPointer?: string
  oasCache: Map<string, Promise<CachedOasEntry>>
  arazzoCache: Map<string, Promise<CachedArazzoEntry>>
  visiting: ReadonlySet<string>
  issuesOut: Array<SpecIssue>
}

async function runOasParseAndSettle({
  fn,
  refPointer,
  ctx,
}: {
  fn: () => Promise<AdapterParseResult<unknown>>
  refPointer: string
  ctx: LoadContext
}): Promise<AdapterParseResult<unknown>> {
  if (!ctx.validateSpecs || !ctx.validateOnly) {
    return fn()
  }
  return Diagnostics.scope((diagnostic) => {
    if (diagnostic.code !== Diagnostics.code.invalidSpec) return
    const oasPointer = diagnostic.location && 'pointer' in diagnostic.location ? diagnostic.location.pointer : undefined
    const message = oasPointer && !diagnostic.message.includes(oasPointer) ? `${diagnostic.message} (${oasPointer})` : diagnostic.message
    ctx.issuesOut.push({
      message,
      help: diagnostic.help ?? 'Fix the problem reported in the referenced OpenAPI document.',
      pointer: ctx.rootPointer ?? refPointer,
    })
  }, fn)
}

function parseOpenApiSource({
  resolvedTarget,
  parentLocation,
  refPointer,
  ctx,
}: {
  resolvedTarget: string
  parentLocation: string | undefined
  refPointer: string
  ctx: LoadContext
}): Promise<CachedOasEntry> {
  const existing = ctx.oasCache.get(resolvedTarget)
  if (existing) return existing

  const promise = (async (): Promise<CachedOasEntry> => {
    const localSources: Array<string> = []
    const subAdapter = createOasSubAdapter({ options: ctx.options, validate: ctx.validateSpecs })

    const parsedOas = await runOasParseAndSettle({
      fn: async () => {
        let parsed: AdapterParseResult<unknown>
        if (urlRegExp.test(resolvedTarget)) {
          parsed = await subAdapter.parse({ type: 'path', path: resolvedTarget }, { signal: ctx.signal, harness: ctx.harness })
          for (const src of parsed.sources ?? [resolvedTarget]) recordSource(localSources, src)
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
          parsed = await subAdapter.parse({ type: 'data', data: rawOasDoc, root: dirname(resolvedTarget) }, { signal: ctx.signal, harness: ctx.harness })
          for (const src of parsed.sources ?? []) recordSource(localSources, src)
        }
        await subAdapter.settle?.()
        return parsed
      },
      refPointer,
      ctx,
    })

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

async function loadDescriptionEntry({
  desc,
  descIndex,
  baseLocation,
  parentLocation,
  ctx,
}: {
  desc: ArazzoDocument['sourceDescriptions'][number]
  descIndex: number
  baseLocation: string
  parentLocation: string | undefined
  ctx: LoadContext
}): Promise<DescriptionEntryResult | undefined> {
  ctx.signal?.throwIfAborted()
  if (ctx.validateOnly && (!desc?.name || !desc?.url)) return undefined
  const resolvedTarget = resolveDescriptionTarget(baseLocation, desc.url)
  const refPointer = `#/sourceDescriptions/${descIndex}`

  if (desc.type === 'openapi') {
    const entry = await parseOpenApiSource({ resolvedTarget, parentLocation, refPointer, ctx })
    return { kind: 'openapi', name: desc.name, slug: stripOasSlug(resolvedTarget), url: desc.url, entry }
  }

  if (desc.type === 'arazzo') {
    const entry = await loadArazzoBundle({
      ...ctx,
      rootPointer: ctx.rootPointer ?? refPointer,
      source: { type: 'path', path: resolvedTarget },
      isRef: true,
      refPointer,
      parentLocation,
    })
    return { kind: 'arazzo', name: desc.name, slug: stripArazzoSlug(resolvedTarget), entry }
  }

  return undefined
}

async function resolveBundleSources({
  doc,
  baseLocation,
  parentLocation,
  ctx,
}: {
  doc: ArazzoDocument
  baseLocation: string
  parentLocation: string | undefined
  ctx: LoadContext
}): Promise<{
  oasSources: Map<string, OasSourceEntry>
  subArazzoSources: Map<string, SubArazzoSourceEntry>
}> {
  const results = await Promise.all(
    (doc.sourceDescriptions ?? []).map((desc, descIndex) => loadDescriptionEntry({ desc, descIndex, baseLocation, parentLocation, ctx })),
  )

  const oasSources = new Map<string, OasSourceEntry>()
  const subArazzoSources = new Map<string, SubArazzoSourceEntry>()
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

const EMPTY_INPUT_NODE = ast.factory.createInput({ meta: {}, schemas: [], operations: [] })

function buildValidateOnlyResult({
  doc,
  preLoadIssues,
  oasSources,
  subArazzoSources,
  localSources,
  ctx,
}: {
  doc: ArazzoDocument
  preLoadIssues: ReadonlyArray<SpecIssue>
  oasSources: ReadonlyMap<string, OasSourceEntry>
  subArazzoSources: ReadonlyMap<string, SubArazzoSourceEntry>
  localSources: Array<string>
  ctx: LoadContext
}): CachedArazzoEntry {
  const issues = validateBundleWorkflows({ doc, oasSources, subArazzoSources, priorIssues: preLoadIssues })
  for (const issue of issues) {
    ctx.issuesOut.push(ctx.rootPointer ? { ...issue, pointer: ctx.rootPointer } : issue)
  }
  const workflowOutputSchemas = new Map<string, Map<string, ast.SchemaNode>>(
    doc.workflows.filter((wf) => wf.workflowId).map((wf) => [wf.workflowId, new Map()]),
  )
  return { bundle: { doc, inputNode: EMPTY_INPUT_NODE, workflowOutputSchemas }, sources: localSources }
}

function buildBundleInputNode({
  doc,
  schemas,
  operations,
}: {
  doc: ArazzoDocument
  schemas: Array<ast.SchemaNode>
  operations: Array<ast.OperationNode>
}): ast.InputNode {
  const rootExtensions = pickExtensions(doc)
  return ast.factory.createInput({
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
  const childVisiting = cacheKey ? new Set([...ctx.visiting, cacheKey]) : ctx.visiting
  const localSources: Array<string> = []
  const localCtx: LoadContext = { ...ctx, sources: localSources, visiting: childVisiting }

  const preLoadIssues = ctx.validateOnly ? collectPreLoadIssues(doc) : []
  const { oasSources, subArazzoSources } = await resolveBundleSources({
    doc,
    baseLocation,
    parentLocation: isRemote ? cacheKey : undefined,
    ctx: localCtx,
  })

  if (ctx.validateOnly) {
    return buildValidateOnlyResult({ doc, preLoadIssues, oasSources, subArazzoSources, localSources, ctx })
  }

  const { schemas, operations, workflowOutputSchemas, issues } = await resolveBundleWorkflows({
    doc,
    arazzoSpecSlug,
    options: ctx.options,
    oasSources,
    subArazzoSources,
    oasSchemaAdapter: ctx.oasSchemaAdapter,
    signal: ctx.signal,
  })
  ctx.issuesOut.push(...issues)

  return {
    bundle: { doc, inputNode: buildBundleInputNode({ doc, schemas, operations }), workflowOutputSchemas },
    sources: localSources,
  }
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
  readonly #schemaAdapter: ReturnType<typeof adapterOas>
  #document: ArazzoDocument | null = null
  #sources: Array<string> = []
  readonly #inputCache = new WeakMap<AdapterSource, InputCacheEntry>()

  constructor(options: AdapterArazzoResolvedOptions) {
    this.#options = options
    this.#schemaAdapter = createOasSubAdapter({ options, validate: false })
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
      validateSpecs: true,
      validateOnly: true,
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
        oasSchemaAdapter: this.#schemaAdapter,
        sources: readSources,
        isRef: false,
        validateSpecs: this.#options.validate,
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
