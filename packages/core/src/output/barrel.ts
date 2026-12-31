import { extname, posix, relative, resolve } from 'node:path'
import { defined, isPathInside, memo, pascalCase, toPosixPath } from '@internals/utils'
import { ast } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { NormalizedPlugin } from '../extension/plugin.ts'
import type { BannerMeta, BarrelType, PluginBarrelConfig } from '../extension/plugin-output.ts'
import type { Config } from '../config/config.ts'

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])
const BARREL_SUFFIX = `/index.ts`

/**
 * A file (no `children`) or directory in the tree barrels are computed from. `path` is absolute and
 * POSIX-normalized, and a directory's `children` are keyed by entry name.
 */
export type TreeNode = { path: string; children?: undefined } | DirectoryNode
export type DirectoryNode = { path: string; children: Map<string, TreeNode> }

/** A directory's children in name order, the way a directory listing sorts them. Every barrel of a generation walks the same tree. */
function sortedChildren(node: DirectoryNode): ReadonlyArray<TreeNode> {
  return memo(sortedChildrenCache, node, () => [...node.children.entries()].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, child]) => child))
}

const sortedChildrenCache = new WeakMap<DirectoryNode, ReadonlyArray<TreeNode>>()

// An empty, `.` or `..` segment, which `posix.relative` would normalize away.
const UNNORMALIZED_SEGMENT = /(?:^|\/)\.{0,2}(?:\/|$)/

function toRelativeModulePath(fromDir: string, filePath: string): string {
  // Tree paths extend their parent's path with `/<name>`, so below `fromDir` the relative path is the rest of the path.
  const rest = filePath.startsWith(`${fromDir}/`) ? filePath.slice(fromDir.length + 1) : undefined
  if (rest && !UNNORMALIZED_SEGMENT.test(rest)) return `./${rest}`
  const relativePath = posix.relative(fromDir, filePath)
  return relativePath.startsWith('../') ? relativePath : `./${relativePath}`
}

type WalkContext = {
  sourceFiles: ReadonlyMap<string, ast.FileNode>
  barrelFiles: Map<string, ast.FileNode>
  reportedCollisions: Set<string>
  recursive: boolean
  namespace: boolean
  additionalExports: ReadonlyArray<ast.ExportNode>
  leafExports: (dirPath: string, leafPath: string) => Array<ast.ExportNode>
}

// `export * from`, which carries no names of its own.
function isWildcard(item: ast.ExportNode): boolean {
  const [first, ...rest] = item.names
  return !rest.length && first?.name === '*' && !first.alias
}

function getExportNames({ item, dirPath, ctx }: { item: ast.ExportNode; dirPath: string; ctx: WalkContext }): Array<string> {
  if (!isWildcard(item)) return item.names.map((name) => name.alias ?? name.name)

  const itemPath = posix.join(dirPath, item.path)
  const barrel = ctx.barrelFiles.get(itemPath)
  if (barrel) return barrel.exports.flatMap((nested) => getExportNames({ item: nested, dirPath: posix.dirname(barrel.path), ctx }))

  return ctx.sourceFiles.get(itemPath)?.sources.flatMap((source) => (isExported(source) && source.name) || []) ?? []
}

/**
 * Builds the `index.ts` for `dirPath`. Keeps the first export of each name and reports later duplicates once per generation.
 */
function makeBarrel(dirPath: string, exports: Array<ast.ExportNode>, ctx: WalkContext): ast.FileNode {
  const { reportedCollisions } = ctx
  const owners = new Map<string, string>()
  const uniqueExports = exports.flatMap((item) => {
    const itemPath = posix.join(dirPath, item.path)
    // A wildcard export carries no names, so collisions are checked against its source file.
    // One module can hold a type and a value with the same name, so its names are deduplicated first.
    const names = new Set(getExportNames({ item, dirPath, ctx }))
    const uniqueNames = new Set(
      [...names].filter((name) => {
        const first = owners.get(name)
        if (!first) {
          owners.set(name, item.path)
          return true
        }

        const key = [name, posix.join(dirPath, first), itemPath].join('\0')
        if (!reportedCollisions.has(key)) {
          reportedCollisions.add(key)
          Diagnostics.report({
            code: Diagnostics.code.barrelDuplicateExport,
            severity: 'error',
            message: `"${name}" is exported by both "${first}" and "${item.path}", so "${dirPath}${BARREL_SUFFIX}" cannot re-export both.`,
            help: 'Rename one of the colliding declarations, or configure the plugin resolver to produce distinct names.',
          })
        }
        return false
      }),
    )

    if (isWildcard(item)) return [item]
    const kept = item.names.filter((name) => uniqueNames.has(name.alias ?? name.name))
    return kept.length > 0 ? [ast.factory.createExport({ path: item.path, names: kept })] : []
  })

  const file = ast.factory.createFile({ baseName: 'index.ts', path: `${dirPath}${BARREL_SUFFIX}`, exports: uniqueExports })
  ctx.barrelFiles.set(file.path, file)
  return file
}

type LeafStrategy = (path: string, sourceFile: ast.FileNode | undefined) => Array<ast.ExportNode>

type LeafNames = { hasSources: boolean; hasExported: boolean; valueNames: Array<string>; typeNames: Array<string> }

// A nested barrel asks for the same file's names once per ancestor folder; only the relative path differs.
const leafNamesCache = new WeakMap<ast.FileNode, LeafNames>()

function getLeafNames(sourceFile: ast.FileNode): LeafNames {
  const { sources } = sourceFile
  return memo(leafNamesCache, sourceFile, () => {
    const valueNames = exportedNames(sources, 'value')
    const values = new Set(valueNames)

    return {
      hasSources: sources.length > 0,
      hasExported: sources.some(isExported),
      valueNames,
      // A value export also re-exports the type with its name.
      typeNames: exportedNames(sources, 'type').filter((name) => !values.has(name)),
    }
  })
}

// A default export can't be re-exported by name.
const isExported = (source: ast.SourceNode): boolean => !source.default && ast.file.isExported(source)

function exportedNames(sources: ReadonlyArray<ast.SourceNode>, space: ast.Space): Array<string> {
  const names = sources.flatMap((source) => (isExported(source) && source.name && ast.file.getSpace(source) === space ? [source.name] : []))
  return [...new Set(names)].toSorted()
}

const everything = (path: string): ast.ExportNode => ast.factory.createExport({ names: [{ name: '*', space: 'value' }], path })

const namedExport = (names: Array<string>, space: ast.Space, path: string): ast.ExportNode =>
  ast.factory.createExport({ names: names.map((name) => ({ name, space })), path })

/**
 * Re-exports the whole module, unless it has sources and none of them is exported.
 */
const allStrategy: LeafStrategy = (path, sourceFile) => {
  const names = sourceFile && getLeafNames(sourceFile)
  return names?.hasSources && !names.hasExported ? [] : [everything(path)]
}

/**
 * Re-exports the indexable names, values and types separately, or the whole module when it has no sources.
 */
const namedStrategy: LeafStrategy = (path, sourceFile) => {
  const names = sourceFile && getLeafNames(sourceFile)
  if (!names?.hasSources) return [everything(path)]

  const { valueNames, typeNames } = names
  return [...(valueNames.length > 0 ? [namedExport(valueNames, 'value', path)] : []), ...(typeNames.length > 0 ? [namedExport(typeNames, 'type', path)] : [])]
}

type FlatWalk = { barrels: Array<ast.FileNode>; leaves: Array<string> }

/**
 * Post-order walk that builds a barrel re-exporting every leaf below the visited directory, for
 * the start node and, with `recursive`, every sub-directory. Also returns the subtree's leaf paths.
 */
function walkFlat(node: DirectoryNode, ctx: WalkContext, isRoot = true): FlatWalk {
  const results = sortedChildren(node).map((child): FlatWalk => (child.children ? walkFlat(child, ctx, false) : { barrels: [], leaves: [child.path] }))
  const barrels = results.flatMap((result) => result.barrels)
  const leaves = results.flatMap((result) => result.leaves)
  const exports = isRoot || ctx.recursive ? leaves.flatMap((leaf) => ctx.leafExports(node.path, leaf)) : []
  if (isRoot) exports.push(...ctx.additionalExports)

  return { barrels: exports.length > 0 ? [...barrels, makeBarrel(node.path, exports, ctx)] : barrels, leaves }
}

/**
 * Recursive walk that builds one barrel per directory, re-exporting files and sub-barrels.
 * Used when nested: true. Leaf files honor the barrel `strategy`, so `named` emits explicit
 * named exports instead of wildcards. Sub-directory barrels are chained with a wildcard
 * re-export, which forwards the names the child barrel already curated. A sub-directory that
 * produced no barrel is never re-exported.
 */
function walkNested(node: DirectoryNode, ctx: WalkContext): Array<ast.FileNode> {
  const results = sortedChildren(node).map((child) => {
    if (!child.children) return { barrels: [], exports: ctx.leafExports(node.path, child.path) }

    // A sub-directory has barrels only when it has its own `index.ts`.
    const barrels = walkNested(child, { ...ctx, namespace: false })
    if (barrels.length === 0) return { barrels, exports: [] }

    const modulePath = toRelativeModulePath(node.path, `${child.path}${BARREL_SUFFIX}`)
    const exports = [everything(modulePath)]
    const name = pascalCase(posix.basename(child.path))
    const alias = /^[A-Za-z]/.test(name) ? name : `_${name}`
    if (ctx.namespace) exports.push(ast.factory.createExport({ names: [{ name: '*', alias, space: 'value' }], path: modulePath }))
    return { barrels, exports }
  })
  const barrels = results.flatMap((result) => result.barrels)
  const exports = results.flatMap((result) => result.exports)

  return exports.length > 0 ? [...barrels, makeBarrel(node.path, exports, ctx)] : barrels
}

/**
 * A directory tree plus the source-file lookup it was built from, scoped to a single output root.
 * Build it once with {@link buildBarrelIndex} and derive every barrel (per-plugin and root) from
 * it via {@link getBarrelFiles}, instead of re-scanning the full file set once per barrel.
 */
export type BarrelIndex = {
  tree: DirectoryNode
  sourceFiles: ReadonlyMap<string, ast.FileNode>
}

/**
 * Indexes `files` once for the directory rooted at `outputPath`: filters to indexable source
 * files under that path and builds their directory tree. Reuse the result across every barrel
 * derived from the same root rather than re-filtering and re-building per barrel.
 */
export function buildBarrelIndex({
  outputPath,
  files,
  sharedPath,
}: {
  outputPath: string
  files: ReadonlyArray<ast.FileNode>
  sharedPath?: string | undefined
}): BarrelIndex {
  const tree: DirectoryNode = { path: toPosixPath(outputPath), children: new Map() }
  // Files under `sharedPath` (the config's `shared.path`) join the tree at the same relative position; `outputPath` wins when both match.
  const roots = sharedPath ? [tree.path, toPosixPath(sharedPath)] : [tree.path]
  const rootOf = (filePath: string) => roots.find((root) => filePath.startsWith(`${root}/`))
  const sourceFiles = new Map(
    files.flatMap((file) => {
      const filePath = toPosixPath(file.path)
      const isSource = rootOf(filePath) !== undefined && !filePath.endsWith(BARREL_SUFFIX) && SOURCE_EXTENSIONS.has(extname(filePath))
      return isSource ? [[filePath, file] as const] : []
    }),
  )

  for (const filePath of sourceFiles.keys()) {
    const parts = filePath
      .slice(defined(rootOf(filePath)).length + 1)
      .split('/')
      .filter(Boolean)
    parts.reduce<DirectoryNode>((dir, part, i) => {
      const path = `${dir.path}/${part}`
      const child = memo(dir.children, part, (): TreeNode => (i === parts.length - 1 ? { path: filePath } : { path, children: new Map() }))
      return child.children ? child : dir
    }, tree)
  }

  return { tree, sourceFiles }
}

/**
 * Locates the directory node for `targetPath` within an index tree. Returns `undefined` when no
 * file exists under `targetPath` (nothing to barrel).
 */
function findDirectory(tree: DirectoryNode, targetPath: string): DirectoryNode | undefined {
  if (targetPath === tree.path) return tree
  if (!targetPath.startsWith(`${tree.path}/`)) return undefined

  const node = targetPath
    .slice(tree.path.length + 1)
    .split('/')
    .reduce<TreeNode | undefined>((current, part) => current?.children?.get(part), tree)
  return node?.children ? node : undefined
}

export type GetBarrelFilesParams = {
  /**
   * Index built once via {@link buildBarrelIndex} for the shared output root.
   */
  index: BarrelIndex
  /** Absolute directory to root the barrel(s) at, a subtree of the index root. Defaults to the index root. */
  targetPath?: string | undefined
  /** `'all'` re-exports whole modules (`export * from './x'`), `'named'` only the indexable named symbols. */
  barrelType: BarrelType
  /** One `index.ts` per sub-directory, each re-exporting only what is directly inside it. */
  nested?: boolean | undefined
  /** Add PascalCase namespace exports for immediate subdirectories and enable nested barrels. */
  namespace?: boolean | undefined
  /** Extra exports to forward from plugin barrels into the root barrel. */
  additionalExports?: ReadonlyArray<ast.ExportNode> | undefined
  /** Also generate a barrel for each sub-directory when `nested` is false. */
  recursive?: boolean | undefined
  /**
   * Collision identities reported by related barrel generations in the same generation.
   */
  reportedCollisions?: Set<string> | undefined
}

/**
 * Returns the barrel `ast.FileNode`s for `targetPath` (or the index root), derived from a shared index.
 * Locating the subtree is a bounded walk down from the root, so deriving many barrels (one per
 * plugin, plus the root) from one index avoids re-scanning the full file set for each.
 *
 * @example
 * ```ts
 * const index = buildBarrelIndex({ outputPath, files })
 * const barrels = getBarrelFiles({ index, targetPath, barrelType })
 * ```
 */
export function getBarrelFiles({
  index,
  targetPath,
  barrelType,
  nested = false,
  namespace = false,
  additionalExports = [],
  recursive = false,
  reportedCollisions = new Set(),
}: GetBarrelFilesParams): Array<ast.FileNode> {
  const node = targetPath ? findDirectory(index.tree, toPosixPath(targetPath)) : index.tree
  if (!node) return []

  const strategy = barrelType === 'named' ? namedStrategy : allStrategy
  const ctx: WalkContext = {
    sourceFiles: index.sourceFiles,
    barrelFiles: new Map(),
    reportedCollisions,
    recursive,
    namespace,
    additionalExports,
    leafExports: (dirPath, leafPath) => strategy(toRelativeModulePath(dirPath, leafPath), index.sourceFiles.get(leafPath)),
  }

  return nested || namespace ? walkNested(node, ctx) : walkFlat(node, ctx).barrels
}

// The `BannerMeta` a barrel gets: no document metadata, only the file.
function toBannerText(value: string | ((meta: BannerMeta) => string), file: ast.FileNode): string {
  if (typeof value === 'string') return value

  return value({
    title: undefined,
    description: undefined,
    version: undefined,
    baseURL: undefined,
    filePath: file.path,
    baseName: file.baseName,
    isBarrel: true,
  })
}

/**
 * Applies a plugin's configured `output.banner`/`footer` to a barrel file, flagged as `isBarrel`.
 *
 * Only when the plugin explicitly sets a banner/footer, so barrels stay banner-free by default and never inherit the
 * implicit "Generated by Kubb" notice.
 */
function withBarrelBannerFooter({ file, plugin }: { file: ast.FileNode; plugin: NormalizedPlugin }): ast.FileNode {
  const { banner, footer } = plugin.options?.output ?? {}
  if (banner === undefined && footer === undefined) return file

  return {
    ...file,
    banner: banner !== undefined ? toBannerText(banner, file) : file.banner,
    footer: footer !== undefined ? toBannerText(footer, file) : file.footer,
  }
}

type PendingBarrel = {
  plugin: NormalizedPlugin
  target: string
  barrelType: BarrelType
  nested: boolean
  namespace: boolean
}

type BarrelEntry = {
  plugin: NormalizedPlugin
  /** The plugin's output directory. */
  target: string
  barrelConfig: PluginBarrelConfig | false
}

type BarrelPlan = {
  excludedPlugins: Set<string>
  // Subdirectories of `barrel: false` plugins, for files without a `meta.pluginName` owner.
  excludedTargets: Array<string>
  pendingBarrels: Array<PendingBarrel>
}

/**
 * Returns the barrel a plugin gets, or `undefined` when it gets none. A plugin whose `output.path` leaves the output
 * directory is reported.
 */
function toPendingBarrel({ entry, base }: { entry: BarrelEntry; base: string }): PendingBarrel | undefined {
  const { plugin, target, barrelConfig } = entry
  if (barrelConfig === false) return undefined

  // A plugin at the output root (no own `output.path`) gets no per-plugin barrel, which would
  // claim every other plugin's directory. The root barrel picks up its files.
  if (target === base) {
    if (barrelConfig.namespace) {
      Diagnostics.report({
        code: Diagnostics.code.pluginWarning,
        severity: 'warning',
        message: `Plugin "${plugin.name}" sets \`output.barrel.namespace\` but writes to the output root, so no namespaces are generated.`,
        help: 'Give the plugin its own `output.path`, such as `client`.',
      })
    }
    return undefined
  }

  // `mode: 'file'` writes a single file, so there is no directory to barrel. The root barrel
  // re-exports that file as a direct leaf of `config.output.path`.
  if (plugin.options.output.mode === 'file') return undefined

  if (!isPathInside(target, base)) {
    Diagnostics.report({
      code: Diagnostics.code.pathTraversal,
      severity: 'error',
      plugin: plugin.name,
      message: `Output path "${plugin.options.output.path}" of plugin "${plugin.name}" resolves outside the output directory "${base}".`,
      help: 'Keep the plugin `output.path` within `config.output.path`.',
      location: { kind: 'config' },
    })
    return undefined
  }

  return { plugin, target, barrelType: barrelConfig.type, nested: barrelConfig.nested ?? false, namespace: barrelConfig.namespace ?? false }
}

/**
 * Reads every plugin's `output.barrel` and returns which plugins get a barrel and which stay out of the root barrel.
 */
function planBarrels({ config, plugins }: BarrelInput): BarrelPlan {
  const base = resolve(config.root, config.output.path)
  const entries = plugins.map((plugin): BarrelEntry => ({
    plugin,
    target: resolve(base, plugin.options.output.path ?? '.'),
    // A plugin-level `false` wins over an enabled root barrel.
    barrelConfig: plugin.options.output?.barrel ?? config.output.barrel ?? false,
  }))
  const excluded = entries.filter((entry) => entry.barrelConfig === false)

  return {
    excludedPlugins: new Set(excluded.map((entry) => entry.plugin.name)),
    // The output root holds every plugin's files, so there only the owner match applies.
    excludedTargets: excluded.map((entry) => entry.target).filter((target) => target !== base && isPathInside(target, base)),
    pendingBarrels: entries.flatMap((entry) => toPendingBarrel({ entry, base }) ?? []),
  }
}

export type BarrelInput = {
  config: Config
  /** Every plugin of the generation, in plugin order. */
  plugins: ReadonlyArray<NormalizedPlugin>
}

/**
 * Returns the barrel of every plugin directory and the root barrel: an `index.ts` per plugin output directory and one at
 * `config.output.path/index.ts`. The `barrels` pass runs it once the plugins are done, before the files are written.
 *
 * A plugin without its own `output.barrel` inherits `config.output.barrel`, and a plugin-level `false` also keeps that
 * plugin's files out of the root barrel. One scan of the files and one directory tree serve every barrel.
 */
export function createBarrels({ files, config, plugins }: BarrelInput & { files: ReadonlyArray<ast.FileNode> }): Array<ast.FileNode> {
  const { excludedPlugins, excludedTargets, pendingBarrels } = planBarrels({ config, plugins })
  const rootBarrelConfig = config.output.barrel ?? false
  // Nothing asks for a barrel, so skip the scan.
  if (rootBarrelConfig === false && pendingBarrels.length === 0) return []
  const outputPath = resolve(config.root, config.output.path)

  // A `barrel: false` plugin gets no barrel and stays out of the root, so drop its files
  // once here. Every barrel below then derives from a single index of what remains.
  const relevantFiles = files.filter((file) => {
    const owner = (file.meta as { pluginName?: string } | undefined)?.pluginName
    if (owner) return !excludedPlugins.has(owner)

    return !excludedTargets.some((target) => isPathInside(file.path, target))
  })

  // Each config's barrels re-export the shared schemas it defines. The shared directory gets none, since each config writes only part of it.
  const index = buildBarrelIndex({
    outputPath,
    files: relevantFiles,
    sharedPath: config.shared && resolve(config.root, config.shared.path),
  })
  const reportedCollisions = new Set<string>()
  // Keyed by path and name: plugins sharing an `output.path` produce the same aliases.
  const namespaceExports = new Map<string, ast.ExportNode>()
  const barrels: Array<ast.FileNode> = []

  pendingBarrels.forEach(({ plugin, target, barrelType, nested, namespace }) => {
    getBarrelFiles({ index, targetPath: target, barrelType, nested, namespace, recursive: true, reportedCollisions }).forEach((file) => {
      barrels.push(withBarrelBannerFooter({ file, plugin }))
      if (file.path !== `${toPosixPath(target)}/index.ts`) return
      file.exports.forEach((item) => {
        const alias = item.names.find((name) => name.name === '*' && name.alias)?.alias
        if (!alias) return
        const itemPath = `./${toPosixPath(relative(outputPath, resolve(target, item.path)))}`
        namespaceExports.set(`${itemPath}\0${alias}`, ast.factory.createExport({ names: [{ name: '*', alias, space: 'value' }], path: itemPath }))
      })
    })
  })

  if (rootBarrelConfig === false) return barrels

  return [...barrels, ...getBarrelFiles({ index, barrelType: rootBarrelConfig.type, additionalExports: [...namespaceExports.values()], reportedCollisions })]
}
