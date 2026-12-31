import type { Key, KubbReactElement } from './kubb-react-element.ts'

const KUBB_ELEMENT = Symbol.for('kubb.element')

/**
 * Fragment marker. A `<>…</>` compiles to `jsx(Fragment, …)`, and `renderJsx`
 * unwraps it while walking the tree.
 */
export const Fragment: unique symbol = Symbol.for('kubb.fragment')

/**
 * Create a Kubb JSX element. The automatic JSX runtime calls this for every tag,
 * so Kubb never depends on React at runtime. The `type` is a host
 * string, a function component, or `Fragment`, and children are folded into
 * `props`.
 */
function createElement(type: unknown, props: Record<string, unknown> | null, key?: Key | null): KubbReactElement {
  return { $$typeof: KUBB_ELEMENT, type, key: key ?? null, props: props ?? {} }
}

/**
 * Returns `true` when `value` is an element this runtime created.
 */
export function isKubbElement(value: unknown): value is KubbReactElement {
  return typeof value === 'object' && value !== null && (value as { $$typeof?: unknown }).$$typeof === KUBB_ELEMENT
}

export const jsx: typeof createElement = createElement
export const jsxs: typeof createElement = createElement
export const jsxDEV: typeof createElement = createElement

export type * from './jsx-namespace.d.ts'
