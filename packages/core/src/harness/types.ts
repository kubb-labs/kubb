import type net from 'node:net'

/**
 * What the harness hands a transport for one request. `lookup` resolves the host, or the proxy when
 * `proxy` is set, and fails for an address the run may not reach.
 */
export type TransportInit = {
  signal: AbortSignal
  headers: Headers
  lookup: net.LookupFunction
  proxy: boolean
}

/**
 * Opens the connection for one GET request and returns the answer as is, a redirect included.
 * The harness checks the host and follows redirects itself.
 *
 * @example
 * ```ts
 * const axiosTransport: Transport = {
 *   guarded: true,
 *   async fetch(url, { signal, headers, lookup }) {
 *     const res = await axios.get(url.href, {
 *       signal, lookup, headers: Object.fromEntries(headers), proxy: false,
 *       maxRedirects: 0, responseType: 'stream', validateStatus: () => true,
 *     })
 *     return new Response(Readable.toWeb(res.data), { status: res.status, headers: res.headers })
 *   },
 * }
 * ```
 */
export type Transport = {
  /**
   * `true` when the transport opens its socket with `lookup`. The harness refuses any other transport
   * for a run that must stay on public hosts, since the address check happens in that lookup.
   */
  guarded: boolean
  fetch(url: URL, init: TransportInit): Promise<Response>
}

/**
 * Which local files a `$ref` may read. `false` reads none, `true` reads any folder, and a list is
 * short for `allow`.
 */
export type SecurityRead =
  | boolean
  | Array<string>
  | {
      /**
       * Folders or globs a file must be inside, relative to the config `root`. Added to the default.
       */
      allow?: Array<string>
      /**
       * Globs that are refused inside `allow` too. Added to the default list of secret files.
       */
      deny?: Array<string>
      /**
       * File endings a `$ref` file must have, such as `.yaml`. Added to the default.
       */
      extensions?: Array<string>
    }

/**
 * Which hosts Kubb may request. `false` reaches none, `true` reaches any host, and a list reaches
 * only those hosts.
 */
export type SecurityNet =
  | boolean
  | Array<string>
  | {
      /**
       * Allows every host whose addresses are all public.
       *
       * @default true
       */
      public?: boolean
      /**
       * Hosts that are always allowed, private ones too: `host`, `*.host` or `host:port`.
       */
      allow?: Array<string>
      /**
       * Hosts that are always refused. It wins over `allow` and `public`.
       */
      deny?: Array<string>
      /**
       * Sends requests through HTTP_PROXY or HTTPS_PROXY. Kubb then checks the hostname only, because the proxy makes the connection.
       */
      proxy?: boolean
      /**
       * The code that opens the connection.
       *
       * @default nodeTransport
       */
      transport?: Transport
    }

/**
 * The limits for one kind of run.
 */
export type SecuritySet = {
  read?: SecurityRead
  net?: SecurityNet
}

/**
 * Where Kubb runs. `cli` is a developer machine, `agent` a Studio agent you host, `sandbox` a shared
 * Studio agent, and `managed` a hosted Studio agent that fetches the spec itself.
 */
export type SecurityKind = 'cli' | 'ci' | 'mcp' | 'agent' | 'sandbox' | 'managed'

/**
 * One set per kind of run. `default` applies where a kind leaves a verb out, except on `sandbox` and
 * `managed`, which only take its `deny` lists.
 *
 * @example
 * ```ts
 * const security: Security = {
 *   default: { read: { allow: ['../shared-schemas'] }, net: { allow: ['specs.corp.internal'] } },
 *   cli: { net: true },
 * }
 * ```
 */
export type Security = { default?: SecuritySet } & Partial<Record<SecurityKind, SecuritySet>>
