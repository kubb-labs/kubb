import { isLessThan, isValid } from 'verkit'

/**
 * Whether `latest` is newer than `installed`. An unknown installed version counts as outdated, and an
 * invalid `latest` never does.
 */
export function isOutdated({ installed, latest }: { installed: string | undefined; latest: string }): boolean {
  if (!isValid(latest)) return false
  return !installed || !isValid(installed) || isLessThan(installed, latest)
}
