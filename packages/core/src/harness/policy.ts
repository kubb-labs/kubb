import { defaultSecurity } from './defaults.ts'
import type { Security, SecurityKind, SecurityNet, SecurityRead, SecuritySet, Transport } from './types.ts'

const SHARED_KINDS = new Set<SecurityKind>(['sandbox', 'managed'])

export type Mode = 'none' | 'list' | 'all'

export type ReadPolicy = {
  mode: Mode
  allow: Array<string>
  deny: Array<string>
  extensions: Array<string>
}

export type NetPolicy = {
  mode: Mode
  public: boolean
  allow: Array<string>
  deny: Array<string>
  proxy: boolean
  transport: Transport
}

export function foldRead({ policy, value }: { policy: ReadPolicy; value: SecurityRead | undefined }): ReadPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  const { allow, deny = [], extensions = [] } = Array.isArray(value) ? { allow: value } : value

  return {
    // An object that only adds deny rules keeps "any folder", and keeps "no file" too.
    mode: allow?.length ? 'list' : policy.mode,
    allow: [...policy.allow, ...(allow ?? [])],
    deny: [...policy.deny, ...deny],
    extensions: [...policy.extensions, ...extensions.map((extension) => extension.toLowerCase())],
  }
}

// A list means only those hosts and `false` means none, which a later object without `public` keeps.
function publicOf(policy: NetPolicy): boolean {
  if (policy.mode === 'none') return false
  return policy.mode === 'all' || policy.public
}

export function foldNet({ policy, value }: { policy: NetPolicy; value: SecurityNet | undefined }): NetPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }
  if (Array.isArray(value)) return { ...policy, mode: 'list', public: false, allow: [...policy.allow, ...value] }
  return mergeNet({ policy, value })
}

function mergeNet({ policy, value }: { policy: NetPolicy; value: Exclude<SecurityNet, boolean | Array<string>> }): NetPolicy {
  // An object that only adds deny rules, a proxy or a transport keeps "any host", and keeps "no host" too.
  const same = !value.allow?.length && value.public === undefined

  return {
    mode: same ? policy.mode : 'list',
    public: value.public ?? publicOf(policy),
    allow: [...policy.allow, ...(value.allow ?? [])],
    deny: [...policy.deny, ...(value.deny ?? [])],
    proxy: value.proxy ?? policy.proxy,
    transport: value.transport ?? policy.transport,
  }
}

function denyOf(value: SecurityRead | SecurityNet | undefined): Array<string> {
  return typeof value === 'object' && !Array.isArray(value) ? (value.deny ?? []) : []
}

// What of a `net` value can only close a run: `false`, its deny list, and `public: false`, which a list implies.
function narrowNet(value: SecurityNet | undefined): SecurityNet {
  if (value === false) return false
  const closed = Array.isArray(value) || (typeof value === 'object' && value.public === false)
  return closed ? { public: false, deny: denyOf(value) } : { deny: denyOf(value) }
}

function narrowOnly(set: SecuritySet | undefined): SecuritySet {
  return { read: set?.read === false ? false : { deny: denyOf(set?.read) }, net: narrowNet(set?.net) }
}

// A shared kind takes only the rules of the config's `default` that close it, so a wide default never opens it.
// A restricted run takes only the closing rules of the whole config.
export function levelsOf({ security, kind, restricted }: { security: Security; kind: SecurityKind; restricted: boolean }): Array<SecuritySet | undefined> {
  const builtIn: Security = defaultSecurity
  const own = restricted || SHARED_KINDS.has(kind) ? narrowOnly(security.default) : security.default

  return [builtIn.default, builtIn[kind], own, restricted ? narrowOnly(security[kind]) : security[kind]]
}
