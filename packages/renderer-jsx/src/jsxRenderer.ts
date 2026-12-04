import { createDiagnosticError } from '@internals/utils'
import { ast } from '@kubb/ast'
import { Fragment, isKubbElement, type JSX } from './jsx-runtime.ts'
import type { JsxRenderer, KubbReactElement } from './types.ts'

type HostTag = keyof JSX.IntrinsicElements
type HostProps = Record<string, unknown>
type HostElement = { [K in HostTag]: { type: K; props: JSX.IntrinsicElements[K] } }[HostTag]
type OnText = (text: string) => void
type OnHost = (host: HostElement) => void

function renderError({ message, help }: { message: string; help: string }): Error {
  return createDiagnosticError({ code: 'KUBB_RENDER_FAILED', message, help })
}

function unexpectedValue(value: unknown): never {
  if (typeof (value as { then?: unknown }).then === 'function') {
    throw renderError({
      message: '[jsx] A component returned a Promise. The JSX renderer does not support async components.',
      help: 'Load the data before rendering, and keep every component synchronous.',
    })
  }
  if (typeof value === 'object' && value !== null && '$$typeof' in value) {
    throw renderError({
      message: `[jsx] A component returned an element from another JSX runtime (${String(value.$$typeof)}).`,
      help: 'Set `jsxImportSource` to `@kubb/renderer-jsx` in the tsconfig or the file pragma, so JSX creates Kubb elements.',
    })
  }
  throw renderError({
    message: `[jsx] A component returned a value of type ${typeof value} that is not a Kubb element, string, number, or array.`,
    help: 'Return JSX, a string, a number, or an array of them.',
  })
}

/** Walks `element` through arrays, Fragments and function components, calling `onText` and `onHost`. */
function walkElement(element: unknown, onText: OnText, onHost: OnHost): void {
  if (element == null || typeof element === 'boolean') return

  if (typeof element === 'string' || typeof element === 'number' || typeof element === 'bigint') {
    onText(String(element))
    return
  }

  if (Array.isArray(element)) {
    for (const child of element) walkElement(child, onText, onHost)
    return
  }

  if (isKubbElement(element)) {
    const { type } = element
    const props = element.props as HostProps

    if (type === Fragment) {
      walkElement(props['children'], onText, onHost)
      return
    }
    if (typeof type === 'function') {
      walkElement((type as (p: unknown) => unknown)(props), onText, onHost)
      return
    }
    if (typeof type === 'string') {
      onHost({ type, props } as HostElement)
    }
    return
  }

  unexpectedValue(element)
}

/** Returns the `children` prop of a host element, or `undefined` for tags without one. */
function childrenOf(host: HostElement): unknown {
  return 'children' in host.props ? host.props.children : undefined
}

type CodeTag = 'kubb-function' | 'kubb-arrow-function' | 'kubb-const' | 'kubb-type'
type CodeHost = Extract<HostElement, { type: CodeTag }>
type CodeFactories = {
  [K in CodeTag]: (props: Omit<JSX.IntrinsicElements[K], 'children' | 'inline'> & { nodes: Array<ast.CodeNode> }) => ast.CodeNode
}

const codeFactories: CodeFactories = {
  'kubb-function': ast.factory.createFunction,
  'kubb-arrow-function': ast.factory.createArrowFunction,
  'kubb-const': ast.factory.createConst,
  'kubb-type': ast.factory.createType,
}

function isCodeHost(host: HostElement): host is CodeHost {
  return host.type in codeFactories
}

function createCodeNode<K extends CodeTag>(type: K, props: JSX.IntrinsicElements[K]): ast.CodeNode {
  // `inline` describes the source block, not the code node.
  const { children, inline: _inline, ...rest } = props

  return codeFactories[type]({ ...rest, nodes: collectCodeNodes(children) })
}

function createJsxNode(children: unknown): Array<ast.CodeNode> {
  let value = ''
  walkElement(
    children,
    (text) => {
      value += text
    },
    () => {},
  )
  return value ? [ast.factory.createJsx(value)] : []
}

// The nodes one host inside a code body adds. `<Origin>` only marks a location, so its children count.
function hostCodeNodes(host: HostElement): Array<ast.CodeNode> {
  if (host.type === 'br') return [ast.factory.createBreak()]
  if (host.type === 'kubb-jsx') return createJsxNode(host.props.children)
  if (host.type === 'kubb-origin') return collectCodeNodes(host.props.children)
  if (isCodeHost(host)) return [createCodeNode(host.type, host.props)]

  throw renderError({
    message: `[jsx] <${host.type}> cannot be part of a code body, such as the children of a <Code>, <Raw>, <Function> or <Const>.`,
    help: 'Move it out of the declaration to the `<File>`, or pass its content as text.',
  })
}

function collectCodeNodes(element: unknown): Array<ast.CodeNode> {
  const nodes: Array<ast.CodeNode> = []

  walkElement(
    element,
    (text) => {
      if (text.trim()) nodes.push(ast.factory.createText(text))
    },
    (host) => {
      nodes.push(...hostCodeNodes(host))
    },
  )

  return nodes
}

/**
 * Gives each source without a pointer the one of the enclosing `Origin`, so the innermost `Origin` wins.
 */
function withOrigin(sources: Array<ast.SourceNode>, pointer: string | undefined): Array<ast.SourceNode> {
  if (!pointer) return sources
  return sources.map((source) => (source.pointer ? source : { ...source, pointer }))
}

type FileChildren = { sources: Array<ast.SourceNode>; exports: Array<ast.ExportNode>; imports: Array<ast.ImportNode> }

function collectFileChildren(element: unknown): FileChildren {
  const sources: Array<ast.SourceNode> = []
  const exports: Array<ast.ExportNode> = []
  const imports: Array<ast.ImportNode> = []

  walkElement(
    element,
    (text) => {
      if (text.trim()) {
        throw renderError({
          message: `[jsx] '${text}' should be part of a <Code> or <Raw> component when using the <File/> component`,
          help: 'Wrap the text in a `<Code>` or `<Raw>` component inside `<File>`.',
        })
      }
    },
    (host) => {
      if (host.type === 'kubb-code') {
        const { name, space, isTypeOnly, export: isExport, default: isDefault, inline, children } = host.props
        sources.push(
          ast.factory.createSource({
            name: name?.toString(),
            ...(space ? { space } : {}),
            // Left unset when not given, so `getSpace` infers the space from the nodes.
            ...(isTypeOnly != null ? { isTypeOnly } : {}),
            export: !!isExport,
            ...(isDefault ? { default: true } : {}),
            ...(inline ? { inline } : {}),
            nodes: collectCodeNodes(children),
          }),
        )
        return
      }

      if (host.type === 'kubb-raw') {
        const { name, children } = host.props
        sources.push(ast.factory.createSource({ name: name?.toString(), isTypeOnly: false, export: false, nodes: collectCodeNodes(children) }))
        return
      }

      if (host.type === 'kubb-export') {
        const { names, name, path, isTypeOnly, asAlias } = host.props
        exports.push(names ? ast.factory.createExport({ names, path }) : ast.factory.createExport({ name, path, isTypeOnly: !!isTypeOnly, asAlias: !!asAlias }))
        return
      }

      if (host.type === 'kubb-import') {
        const { names, name, path, root, isTypeOnly, isNameSpace } = host.props
        imports.push(
          names
            ? ast.factory.createImport({ names, path, root })
            : ast.factory.createImport({ name, path, root, isTypeOnly: !!isTypeOnly, isNameSpace: !!isNameSpace }),
        )
        return
      }

      // A declaration directly under a file is its own source. `export` lists it in barrels.
      if (isCodeHost(host)) {
        const { name, export: canExport, inline } = host.props
        const isDefault = 'default' in host.props && !!host.props.default
        const node = createCodeNode(host.type, host.props)
        sources.push(
          ast.factory.createSource({
            name,
            ...(host.type === 'kubb-type' ? { isTypeOnly: true } : {}),
            export: !!canExport,
            ...(isDefault ? { default: true } : {}),
            // An inline declaration lends its body to importing files in place of its name.
            ...(inline && 'nodes' in node ? { inline: { expression: ast.node.getText(node.nodes) } } : {}),
            nodes: [node],
          }),
        )
        return
      }

      const nested = collectFileChildren(childrenOf(host))
      sources.push(...(host.type === 'kubb-origin' ? withOrigin(nested.sources, host.props.pointer) : nested.sources))
      exports.push(...nested.exports)
      imports.push(...nested.imports)
    },
  )

  return { sources, exports, imports }
}

function createFileNode(props: JSX.IntrinsicElements['kubb-file']): ast.FileNode {
  const { sources, exports, imports } = collectFileChildren(props.children)
  // Not `ast.factory.createFile`: it prunes imports, which must wait until `FileManager` merged same-path fragments.
  const file: ast.UserFileNode = {
    baseName: props.baseName,
    path: props.path,
    meta: props.meta || {},
    footer: props.footer,
    banner: props.banner,
    copy: props.copy,
    inline: props.inline,
    sources,
    exports,
    imports,
  }

  return file as unknown as ast.FileNode
}

/**
 * Factory for a renderer that walks the JSX tree in a single recursive pass,
 * with no React reconciler or scheduler. Kit renders a template's JSX with it by default;
 * pass it as `renderer` to `addTemplate` to set it explicitly. Kubb core calls the factory
 * once per render cycle and stays generic, with no hard dependency on `@kubb/renderer-jsx`.
 * Every component must be a pure function. Hooks, suspense and class components are not supported.
 *
 * @example Wire up a JSX template
 * ```tsx
 * import { addTemplate, defineTemplate } from '@kubb/kit'
 * import { File, jsxRenderer } from '@kubb/renderer-jsx'
 *
 * export const typesTemplate = defineTemplate<PluginTs>({
 *   kind: 'Schema',
 *   render(node, ctx) {
 *     return <File {...ctx.file(node)}>…</File>
 *   },
 * })
 *
 * // In the plugin's `setup`:
 * addTemplate(typesTemplate, { renderer: jsxRenderer })
 * ```
 */
export const jsxRenderer = (): JsxRenderer => {
  const files: Array<ast.FileNode> = []

  function collectFiles(element: unknown): void {
    walkElement(
      element,
      () => {},
      (host) => {
        if (host.type === 'kubb-file') {
          files.push(createFileNode(host.props))
          return
        }
        collectFiles(childrenOf(host))
      },
    )
  }

  return {
    async render(element: KubbReactElement): Promise<void> {
      collectFiles(element)
    },
    get files() {
      return files
    },
    [Symbol.dispose]() {},
  }
}
