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

/**
 * `value` without the query string, fragment, or credentials of a URL, safe to log. A presigned URL keeps its
 * signature in the query string. Any value that is not an absolute URL comes back as-is.
 */
export function redactUrl(value: string): string {
  if (!URL.canParse(value)) return value
  const url = new URL(value)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return value
  url.username = ''
  url.password = ''
  url.search = ''
  url.hash = ''
  return url.href
}
