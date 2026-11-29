import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { isPathInside, toPosixPath } from '@internals/utils'
import { host } from '../host.ts'

const GLOB_TOKENS: Record<string, string> = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }

// Only a closed `{a,b}` is an alternation, so a lone brace in a folder name stays a literal.
function globSource(glob: string): string {
  return glob.replace(/\{([^{}/]*)\}|\*\*\/|\*\*|[*?]|[.+^$(){}|[\]\\]/g, (token, group?: string) => {
    if (group !== undefined) return `(?:${group.split(',').map(globSource).join('|')})`
    return GLOB_TOKENS[token] ?? `\\${token}`
  })
}

function globToRegExp(glob: string): RegExp {
  return new RegExp(`^${globSource(glob)}$`)
}

export function isGlob(pattern: string): boolean {
  return /[*?]|\{[^{}/]*\}/.test(pattern)
}

export function expand({ pattern, root }: { pattern: string; root: string }): string {
  if (pattern.startsWith('**/')) return pattern
  if (pattern.startsWith('~/')) return path.join(os.homedir(), pattern.slice(2))
  return path.resolve(root, pattern)
}

export function matchesPath({ pattern, file, root }: { pattern: string; file: string; root: string }): boolean {
  const absolute = expand({ pattern, root })
  if (!isGlob(pattern)) return isPathInside(file, absolute)
  return globToRegExp(toPosixPath(absolute)).test(toPosixPath(file))
}

// As in Vite's `server.fs.deny`, a pattern without a slash matches the file name in any folder.
export function isDenied({ pattern, file, root }: { pattern: string; file: string; root: string }): boolean {
  if (!pattern.includes('/')) return globToRegExp(pattern).test(path.basename(file))
  return matchesPath({ pattern, file, root })
}

export function hostOf(url: URL): string {
  return url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
}

export function portOf(url: URL): string {
  return url.port || (url.protocol === 'https:' ? '443' : '80')
}

// `host`, `host:port`, `[v6]:port` or a bare IPv6 address, whose colons are not a port.
function splitHost(pattern: string): { name: string; port?: string } {
  const [, bracketed, name = pattern, port] = /^(?:\[(.+)\]|([^:]*))(?::(\d+))?$/.exec(pattern) ?? []
  const address = bracketed ?? name
  // The URL parser writes an IPv6 address in its short form, so the pattern gets the same form.
  return { name: net.isIPv6(address) ? hostOf(new URL(`http://[${address}]`)) : address, port }
}

export function matchesHost({ pattern, url }: { pattern: string; url: URL }): boolean {
  const { name, port } = splitHost(pattern.toLowerCase())
  if (port && port !== portOf(url)) return false
  const host = hostOf(url)
  if (name.startsWith('*.')) return host.endsWith(name.slice(1))
  return host === name
}

function hasProxy(url: URL): boolean {
  const env = host.env()
  const names = url.protocol === 'https:' ? ['HTTPS_PROXY', 'https_proxy'] : ['HTTP_PROXY', 'http_proxy']
  return names.some((name) => Boolean(env[name]))
}

// A host on NO_PROXY gets a direct connection, as `example.com`, `.example.com`, `host:port` or `*`.
function bypassesProxy(url: URL): boolean {
  const env = host.env()
  const entries = (env['NO_PROXY'] || env['no_proxy'] || '').split(',').map((entry) => entry.trim().replace(/^\*?\./, ''))

  return entries.some((entry) => entry === '*' || (entry !== '' && [entry, `*.${entry}`].some((pattern) => matchesHost({ pattern, url }))))
}

export function usesProxy(url: URL): boolean {
  return hasProxy(url) && !bypassesProxy(url)
}

// Without the fragment, which is never sent.
export function requestOf(url: string | URL): string {
  const { href, hash } = new URL(url)
  return hash ? href.slice(0, -hash.length) : href
}
