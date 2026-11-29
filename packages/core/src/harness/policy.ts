import { defaultSecurity } from './defaults.ts'
import type { Security, SecurityNet, SecurityRead, Transport } from './types.ts'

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
  const { allow = [], deny = [], extensions = [] } = value

  return {
    mode: 'list',
    allow: [...policy.allow, ...allow],
    deny: [...policy.deny, ...deny],
    extensions: [...policy.extensions, ...extensions.map((extension) => extension.toLowerCase())],
  }
}

export function foldNet({ policy, value }: { policy: NetPolicy; value: SecurityNet | undefined }): NetPolicy {
  if (value === undefined) return policy
  if (value === false) return { ...policy, mode: 'none', allow: [] }
  if (value === true) return { ...policy, mode: 'all' }

  return {
    mode: 'list',
    public: value.public ?? policy.public,
    allow: [...policy.allow, ...(value.allow ?? [])],
    deny: [...policy.deny, ...(value.deny ?? [])],
    proxy: value.proxy ?? policy.proxy,
    transport: value.transport ?? policy.transport,
  }
}

function denyOf(value: SecurityRead | SecurityNet | undefined): Array<string> {
  return typeof value === 'object' ? (value.deny ?? []) : []
}

// What of a config can only close a run: `false`, the deny lists, and `net.public: false`.
function narrowOnly({ read, net }: Security): Security {
  const closesPublic = typeof net === 'object' && net.public === false

  return {
    read: read === false ? false : { deny: denyOf(read) },
    net: net === false ? false : { deny: denyOf(net), ...(closesPublic && { public: false }) },
  }
}

/**
 * The rules to fold, in order: the built-in ones, then the config. A `restricted` run takes only what closes it
 * from the config. Without `files`, no local file is read, whatever the config says.
 */
export function levelsOf({ security, restricted, files }: { security: Security; restricted: boolean; files: boolean }): Array<Security> {
  return [defaultSecurity, restricted ? narrowOnly(security) : security, ...(files ? [] : [{ read: false }])]
}
