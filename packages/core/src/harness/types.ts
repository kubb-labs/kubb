import type net from 'node:net'

export type TransportInit = {
  signal: AbortSignal
  headers: Headers
  lookup: net.LookupFunction
  proxy: boolean
}

/**
 * Opens the connection for one GET request and returns the answer as is, a redirect included.
 * The harness checks the host and follows redirects itself.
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
 * Which local files a `$ref` may read: none for `false`, any folder for `true`, and a list is short for `allow`.
 * `extensions` are the endings a file must have.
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
       * Allows every host whose addresses are all public. On unless set to `false`.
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
       * The code that opens the connection, `nodeTransport` when unset.
       */
      transport?: Transport
    }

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
 */
export type Security = { default?: SecuritySet } & Partial<Record<SecurityKind, SecuritySet>>
