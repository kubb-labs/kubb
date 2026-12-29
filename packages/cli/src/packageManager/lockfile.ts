import type { Agent } from 'package-manager-detector'

/** The lockfile each package manager writes, by agent. Yarn Berry and Bun's binary `bun.lockb` hold no npm integrity. */
export const LOCKFILES: Partial<Record<Agent, string>> = {
  npm: 'package-lock.json',
  pnpm: 'pnpm-lock.yaml',
  'pnpm@6': 'pnpm-lock.yaml',
  yarn: 'yarn.lock',
  'yarn@berry': 'yarn.lock',
  bun: 'bun.lock',
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const SHA512 = 'sha512-[A-Za-z0-9+/]+={0,2}'

/**
 * The `sha512-<base64>` integrity a lockfile records for `name@version`, or `undefined` when it lists
 * no SHA-512 hash for that version.
 */
export function lockfileIntegrity({ agent, text, name, version }: { agent: Agent; text: string; name: string; version: string }): string | undefined {
  const spec = `${name}@${version}`
  if (agent === 'npm') {
    const packages = (JSON.parse(text) as { packages?: Record<string, { version?: string; integrity?: string }> }).packages ?? {}
    const entry = Object.entries(packages).find(
      ([path, value]) => (path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`)) && value.version === version,
    )
    return entry?.[1].integrity?.match(new RegExp(`^${SHA512}$`))?.[0]
  }
  if (agent === 'pnpm' || agent === 'pnpm@6') {
    return text.match(new RegExp(`^ {2}'?/?${escape(spec)}'?:\\s*\\n\\s+resolution: \\{integrity: (${SHA512})`, 'm'))?.[1]
  }
  if (agent === 'bun') return text.match(new RegExp(`\\["${escape(spec)}",[^\\n]*?"(${SHA512})"`))?.[1]

  const block = text.split(/\n\s*\n/).find((lines) => {
    const [header = '', ...rest] = lines.trim().split('\n')
    const names = header
      .replace(/:$/, '')
      .split(', ')
      .map((specifier) => specifier.replace(/^"|"$/g, ''))
    return names.some((specifier) => specifier.startsWith(`${name}@`)) && rest.some((line) => line.trim() === `version "${version}"`)
  })
  return block?.match(new RegExp(`^\\s+integrity (${SHA512})$`, 'm'))?.[1]
}
