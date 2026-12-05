import process from 'node:process'
import { getErrorMessage } from '@internals/utils'
import type { ExtensionManifest } from '@kubb/core'
import { isRangeSubset, isValid, normalizeRange, rangesIntersect, satisfies } from 'verkit'
import { logWarn } from '../ui/log.ts'
import type { PackageManagerInfo } from './init/utils.ts'
import { installWithSpinner } from './installWithSpinner.ts'

/** Warns when the version of `name` the project has installed is outside the `range` that `plugin` needs. */
function warnOutsideRange({ plugin, name, range, installed }: { plugin: string; name: string; range: string; installed: string | undefined }): void {
  if (installed !== undefined && isValid(installed) && !satisfies(installed, range)) logWarn(`${plugin} needs ${name}@${range}, and ${installed} is installed.`)
}

/**
 * The versions both `a` and `b` allow, as one range: each `||` part of `a` joined with each part of `b` it
 * overlaps, such as `>=4.1.5 ~4.1.0`. A hyphen range is written out first, since it cannot share a part.
 */
function intersect({ a, b }: { a: string; b: string }): string {
  const parts = (range: string) => range.split('||').map((part) => (part.includes(' - ') && normalizeRange(part)) || part.trim())
  return parts(a)
    .flatMap((left) => parts(b).flatMap((right) => (rangesIntersect(left, right) ? [`${left} ${right}`] : [])))
    .join(' || ')
}

/**
 * The range to install for `name` when `plugin` asks for `range` and an earlier target asked for `current`: the
 * narrower of the two, the versions both allow when they only partly overlap, or `range`, with a warning, when
 * they do not overlap.
 */
function pickRange({ plugin, name, range, current }: { plugin: string; name: string; range: string; current: string | undefined }): string {
  if (current === undefined || isRangeSubset(range, current)) return range
  if (isRangeSubset(current, range)) return current
  if (rangesIntersect(range, current)) return intersect({ a: current, b: range })
  logWarn(`${name}@${current} and ${name}@${range} do not overlap. Installing ${name}@${range} for ${plugin}.`)
  return range
}

/**
 * The packages the generated code of `targets` imports that the project's `package.json` does not
 * list, mapped to their semver range. When two targets list one package, the narrower range wins, so a
 * plugin that needs `zod@^4.2.0` is not held back by one that accepts `^4.0.0`, and two ranges that only partly
 * overlap become the versions both allow. When the two do not overlap, the later target's range wins, so
 * callers put the extension the user asked for last.
 * A listed package stays at its version.
 */
export function missingRuntimeDependencies({
  targets,
  versions,
}: {
  targets: Array<{ manifest: ExtensionManifest }>
  versions: Map<string, string | undefined>
}): Map<string, string> {
  const ranges = new Map<string, string>()
  for (const { manifest } of targets) {
    for (const [name, range] of Object.entries(manifest.runtimeDependencies ?? {})) {
      warnOutsideRange({ plugin: manifest.name, name, range, installed: versions.get(name) })
      if (!versions.has(name)) ranges.set(name, pickRange({ plugin: manifest.name, name, range, current: ranges.get(name) }))
    }
  }
  return ranges
}

/** The install specs for `runtime`, such as `zod@^4.0.0`. */
export function toRuntimeSpecs(runtime: Map<string, string>): Array<string> {
  return [...runtime].map(([name, range]) => `${name}@${range}`)
}

/**
 * Installs `runtime` into `dependencies`, so the libraries ship with the app. An empty `runtime` installs nothing.
 * A failed install warns, sets exit code 1, and returns false instead of throwing, so the command still writes
 * the config: the plugins are installed by then.
 */
export async function installRuntimeDependencies({
  runtime,
  packageManager,
  cwd,
  install = (packages) => installWithSpinner({ packages, names: [...runtime.keys()].join(', '), packageManager, cwd, mode: 'prod' }),
}: {
  runtime: Map<string, string>
  packageManager: PackageManagerInfo
  cwd: string
  /** Runs the install of `packages`, which must save them to `dependencies`. Defaults to the install log. */
  install?: (packages: Array<string>) => Promise<unknown>
}): Promise<boolean> {
  if (!runtime.size) return true
  const specs = toRuntimeSpecs(runtime)
  try {
    await install(specs)

    return true
  } catch (error) {
    logWarn(`Could not install ${specs.join(' ')}: ${getErrorMessage(error)}`)
    process.exitCode = 1

    return false
  }
}
