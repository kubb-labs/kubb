import { readPointer } from './json-pointer.ts'

// Bun polyfills `process.versions.node`, so detection keys off the globals instead.
const isBun = typeof Bun !== 'undefined'
const isDeno = 'Deno' in globalThis

/**
 * The JavaScript runtime executing the current process: its name, version and whether it is Bun.
 *
 * @example
 * ```ts
 * runtime.name // 'bun' when run with `bun kubb`, 'node' otherwise
 * ```
 */
export const runtime = { isBun, ...detect() } as const

function detect(): { name: 'bun' | 'deno' | 'node'; version: string } {
  if (isBun) return { name: 'bun', version: process.versions.bun ?? '' }
  if (isDeno) {
    const version = readPointer(globalThis, '#/Deno/version/deno')
    return { name: 'deno', version: typeof version === 'string' ? version : '' }
  }
  return { name: 'node', version: process.versions?.node ?? '' }
}

/**
 * Returns `true` when a known CI provider has set its environment variable.
 * `CI=false` and `CI=0` count as not CI, so a user can opt out locally.
 */
export function isCIEnvironment(): boolean {
  const ci = process.env.CI
  return !!(
    (ci && ci !== 'false' && ci !== '0') ||
    process.env.GITHUB_ACTIONS ||
    process.env.GITLAB_CI ||
    process.env.BITBUCKET_BUILD_NUMBER ||
    process.env.JENKINS_URL ||
    process.env.CIRCLECI ||
    process.env.TRAVIS ||
    process.env.TEAMCITY_VERSION ||
    process.env.BUILDKITE ||
    process.env.TF_BUILD
  )
}
