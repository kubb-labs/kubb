import type net from 'node:net'

/**
 * Opens the connection for one GET request and returns the answer as is, a redirect included.
 * The harness checks the host and follows redirects itself.
 */
export type Transport = {
  /**
   * `true` when the transport opens a new socket with `lookup` for every request, never a kept-alive one. The harness
   * refuses any other transport for a run that must stay on public hosts, since the address check happens in that lookup.
   */
  guarded: boolean
  fetch(url: URL, init: { signal: AbortSignal; headers: Headers; lookup: net.LookupFunction; proxy: boolean }): Promise<Response>
}

/**
 * Which local files a `$ref` may read: none for `false`, any folder for `true`.
 * `extensions` are the endings a file must have.
 */
export type SecurityRead =
  | boolean
  | {
      /**
       * Folders or globs a file must be inside, relative to the config `root`. Added to the project folder.
       */
      allow?: Array<string>
      /**
       * Globs that are refused inside `allow` too. Added to the built-in list of secret files.
       */
      deny?: Array<string>
      extensions?: Array<string>
    }

/**
 * Which hosts Kubb may request: none for `false`, any host for `true`.
 */
export type SecurityNet =
  | boolean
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

/**
 * What a spec may make Kubb read. The same rules apply wherever Kubb runs.
 */
export type Security = {
  read?: SecurityRead
  net?: SecurityNet
}
