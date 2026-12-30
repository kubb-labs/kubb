// `URL` keeps IPv6 brackets, so `::1` is `[::1]`.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Whether `hostname`, as `URL` writes it, names this machine. */
export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname)
}

/** Whether `url` is `https:`, or plain `http:` to this machine, so nothing crosses the network unencrypted. */
export function isSecureUrl(url: URL): boolean {
  return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackHost(url.hostname))
}

const REDACTED_PROTOCOLS = new Set(['http:', 'https:', 'git+http:', 'git+https:'])

/**
 * `value` without the query string, fragment, or credentials of a URL, safe to log. A presigned URL keeps its
 * signature in the query string. A git input (`git+https://…#<ref>:<path>`) keeps its fragment, which names the ref
 * and path. Any value that is not an absolute URL comes back as-is.
 */
export function redactUrl(value: string): string {
  if (!URL.canParse(value)) return value
  const url = new URL(value)
  if (!REDACTED_PROTOCOLS.has(url.protocol)) return value
  url.username = ''
  url.password = ''
  url.search = ''
  if (!url.protocol.startsWith('git+')) url.hash = ''
  return url.href
}

/** `text` with every URL in it passed through {@link redactUrl}, for an error message that may quote one. */
export function redactUrls(text: string): string {
  // Credentials can hold a quote or an `@`, so they end at the last `@` before the path.
  return text.replace(/https?:\/\/(?:[^\s/?#]*@)?[^\s"'`<>]+/gi, (url) => redactUrl(url))
}
