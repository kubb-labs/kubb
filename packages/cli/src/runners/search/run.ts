import process from 'node:process'
import { styleText } from 'node:util'
import { getErrorMessage } from '@internals/utils'
import { readInstalledPackages, type RegistryEntry } from '@kubb/core'
import { logOutro } from '../../ui/intro.ts'
import { logBlock, logError } from '../../ui/log.ts'
import { formatTable } from '../../ui/table.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { byShortId, fetchRegistryIndex, registryUrl, summarize, toShortId } from '../../utils/registry.ts'

/** How many matches `kubb search` prints before it counts the rest. */
const MAX_ROWS = 20

export type SearchRow = {
  id: string
  version: string
  description: string
  installed: boolean
}

/** Whether every word in `query` appears, ignoring case, in the entry's id, package, display name, or description. */
export function matchesQuery({ entry, query }: { entry: RegistryEntry; query: string }): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const fields = [entry.id, entry.artifact.package, entry.manifest.displayName, entry.manifest.description].map((field) => field.toLowerCase())

  return words.length > 0 && words.every((word) => fields.some((field) => field.includes(word)))
}

/** The registry extensions that match `query`, sorted by short id, each marked when `package.json` in `cwd` installs it. */
export async function searchExtensions({ query, cwd, registry }: { query: string; cwd: string; registry: string }): Promise<Array<SearchRow>> {
  const [entries, installed] = await Promise.all([fetchRegistryIndex({ registry }), readInstalledPackages({ root: cwd })])
  const installedPackages = new Set(installed.map((item) => item.package))

  return entries
    .filter((entry) => matchesQuery({ entry, query }))
    .sort(byShortId)
    .map((entry) => ({
      id: toShortId(entry.id),
      version: entry.artifact.version,
      description: summarize(entry.manifest.description),
      installed: installedPackages.has(entry.artifact.package),
    }))
}

/** Prints up to 20 registry extensions that match `query`, then how many more matched. */
export async function run({ query }: { query: string }): Promise<void> {
  try {
    const rows = await searchExtensions({ query, cwd: process.cwd(), registry: registryUrl() })
    if (!rows.length) {
      logOutro(`No extensions match "${query}". Try one word, such as zod.`)
      return
    }

    const header = ['ID', 'VERSION', 'DESCRIPTION']
    const cells = rows.slice(0, MAX_ROWS).map((row) => [row.installed ? `${row.id} (installed)` : row.id, row.version, row.description])
    const [head, ...body] = formatTable([header, ...cells])
    const more = rows.length - MAX_ROWS
    logBlock([styleText('dim', head!), ...body, ...(more > 0 ? [styleText('dim', `and ${more} more. Add a word to narrow the search.`)] : [])])
  } catch (error) {
    logError(getErrorMessage(error))
    process.exitCode = exitCodeOf(error)
  }
}
