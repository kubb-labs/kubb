import { existsSync, readFileSync } from 'node:fs'
import nodeModule, { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isObject } from '@internals/utils'
import { needsTransform, transformSource } from './transform-source.ts'

/**
 * Marks a module as part of a config load. Its value is the load's number, so the URL of every
 * file is new on each load and Node evaluates the file again.
 */
const LOAD_PARAM = 'kubb-load'

/**
 * Extensions tried for an import written without one, or written as `.js` for a TypeScript file.
 */
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'] as const

const TYPESCRIPT_EXTENSION = /\.[cm]?tsx?$/
const JSX_EXTENSION = /\.[jt]sx$/
const JAVASCRIPT_AS_WRITTEN = /\.[cm]?jsx?$/
const ESM_SYNTAX = /^\s*(?:import|export)\b(?!\s+type\b)/m

const require = createRequire(import.meta.url)

/**
 * CommonJS files the last loads evaluated. `require` caches by file name, not by URL, so each is
 * dropped from that cache before the next load.
 */
const commonJsFiles = new Set<string>()

let loads = 0
let isRegistered = false

/**
 * Per-call options for {@link loadModule}.
 */
export type LoadModuleOptions = {
  /**
   * Return the module's default export instead of the full namespace.
   */
  default?: boolean
}

/**
 * The load a module belongs to, or `undefined` for a module outside a config load. A CommonJS file
 * counts by its name, since `require` gives its imports a parent without the query.
 */
function loadOf(url: string | undefined): string | undefined {
  if (!url?.startsWith('file:')) return undefined

  const parsed = new URL(url)

  return parsed.searchParams.get(LOAD_PARAM) ?? (commonJsFiles.has(fileURLToPath(parsed)) ? String(loads) : undefined)
}

/**
 * The names CommonJS gives every file. A TypeScript config in a CommonJS project may use them
 * next to `import` and `export`, so each one the file reads and does not declare is defined.
 * The definitions go in front of the first line, which keeps the line numbers.
 */
const COMMONJS_GLOBALS = [
  { name: 'require', definition: 'const require = (await import("node:module")).createRequire(import.meta.url);' },
  { name: '__filename', definition: 'const __filename = import.meta.filename;' },
  { name: '__dirname', definition: 'const __dirname = import.meta.dirname;' },
] as const

function withCommonJsGlobals(source: string): string {
  const definitions = COMMONJS_GLOBALS.filter(({ name }) => {
    const reads = new RegExp(`\\b${name}\\b`)
    const declares = new RegExp(`\\b(?:const|let|var|function)\\s+${name}\\b|\\bimport\\b[^;'"]*\\b${name}\\b`)

    return reads.test(source) && !declares.test(source)
  }).map(({ definition }) => definition)

  return definitions.length ? `${definitions.join(' ')} ${source}` : source
}

/**
 * The files a relative import may mean when Node does not find it as written: the same path with
 * an extension, the TypeScript file behind a `.js` import, or the `index` file of a folder.
 */
function candidatesOf(specifier: string, parentURL: string): Array<string> {
  const base = fileURLToPath(new URL(specifier, parentURL))
  const bare = base.replace(JAVASCRIPT_AS_WRITTEN, '')

  return [
    ...RESOLVE_EXTENSIONS.map((extension) => `${base}${extension}`),
    ...(bare === base ? [] : RESOLVE_EXTENSIONS.map((extension) => `${bare}${extension}`)),
    ...RESOLVE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`)),
  ]
}

/**
 * Reads a TypeScript or JSX file and gives Node what it can run: the format, and the source with
 * JSX and enums compiled. Node strips the types of a `-typescript` format itself.
 */
function compile(filePath: string): { format: string; source: string } {
  const source = readFileSync(filePath, 'utf8')
  // A `.ts` file with `import` or `export` is an ES module, whatever the `type` of its package says.
  const isCommonJs = filePath.endsWith('.cts') || (filePath.endsWith('.ts') && !ESM_SYNTAX.test(source))
  if (isCommonJs) commonJsFiles.add(filePath)

  const code = needsTransform(filePath, source) ? transformSource(source, filePath) : source

  return {
    format: `${isCommonJs ? 'commonjs' : 'module'}${TYPESCRIPT_EXTENSION.test(filePath) ? '-typescript' : ''}`,
    source: isCommonJs ? code : withCommonJsGlobals(code),
  }
}

/**
 * Registers the hooks that let Node run a config module, once per process. They only act on the
 * config and the project files it imports, each marked by {@link LOAD_PARAM}. Packages in
 * `node_modules` and every other import of the process load as usual.
 */
function register(): void {
  if (isRegistered) return
  isRegistered = true

  // Bun has no module hooks and needs none: it runs TypeScript and JSX itself.
  if (typeof nodeModule.registerHooks !== 'function') return

  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      const load = loadOf(context.parentURL)
      if (load === undefined || !context.parentURL) return nextResolve(specifier, context)

      let resolved: ReturnType<typeof nextResolve>
      try {
        resolved = nextResolve(specifier, context)
      } catch (error) {
        if (!/^\.{0,2}\//.test(specifier)) throw error
        const found = candidatesOf(specifier, context.parentURL).find((candidate) => existsSync(candidate))
        if (!found) throw error
        // `require` takes a path, and `import` a URL.
        resolved = nextResolve(context.conditions.includes('require') ? found : pathToFileURL(found).href, context)
      }
      if (!resolved.url.startsWith('file:') || resolved.url.includes('/node_modules/')) return resolved

      const url = new URL(resolved.url)
      url.searchParams.set(LOAD_PARAM, load)

      return { ...resolved, url: url.href }
    },
    load(url, context, nextLoad) {
      if (loadOf(url) === undefined) return nextLoad(url, context)

      const filePath = fileURLToPath(url)
      if (TYPESCRIPT_EXTENSION.test(filePath) || JSX_EXTENSION.test(filePath)) return { ...compile(filePath), shortCircuit: true }

      const loaded = nextLoad(url, context)
      if (!loaded.format?.startsWith('commonjs')) return loaded

      // `export default` in a `.cjs` file, or in a `.js` file of a CommonJS package, still runs as an ES module.
      const written = readFileSync(filePath, 'utf8')
      if (ESM_SYNTAX.test(written)) return { format: 'module', source: withCommonJsGlobals(written), shortCircuit: true }
      commonJsFiles.add(filePath)

      return loaded
    },
  })
}

/**
 * Loads a Kubb TypeScript or JavaScript config module with Node's own module loader.
 *
 * Node strips the types. JSX in an imported `.tsx` or `.jsx` file compiles to the
 * `@kubb/renderer-jsx` runtime, and an import may leave out the extension. Every load
 * re-evaluates the config and the project files it imports, so an edit on disk is picked up by
 * the next load. A package from `node_modules` stays cached until the process restarts.
 *
 * @example
 * ```ts
 * const config = await loadModule('/abs/kubb.config.ts', { default: true })
 * ```
 */
export async function loadModule<T = unknown>(filePath: string, options?: LoadModuleOptions): Promise<T> {
  register()
  for (const file of commonJsFiles) delete require.cache[file]
  commonJsFiles.clear()

  loads += 1
  const url = pathToFileURL(filePath)
  url.searchParams.set(LOAD_PARAM, String(loads))

  const mod: unknown = await import(url.href)
  const value = options?.default && isObject(mod) ? (mod.default ?? mod) : mod
  return value as T
}
