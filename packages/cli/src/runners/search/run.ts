import process from 'node:process'
import { getErrorMessage } from '@internals/utils'
import { readInstalledPackages } from '@kubb/core'
import { logOutro } from '../../ui/intro.ts'
import { logError } from '../../ui/log.ts'
import { logTable } from '../../ui/table.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { byShortId, fetchRegistryIndex, isRegistryMatch, registryUrl, searchWords, summarize, toShortId } from '../../utils/registry.ts'

/** How many matches `kubb search` prints before it counts the rest. */
const MAX_ROWS = 20

export type SearchRow = {
  id: string
  version: string
  description: string
  installed: boolean
}

/** The registry extensions that match `query`, sorted by short id, each marked when `package.json` in `cwd` installs it. */
export async function searchExtensions({ query, cwd, registry }: { query: string; cwd: string; registry: string }): Promise<Array<SearchRow>> {
  const [entries, installed] = await Promise.all([fetchRegistryIndex({ registry }), readInstalledPackages({ root: cwd })])
  const installedPackages = new Set(installed.map((item) => item.package))
  const words = searchWords(query)

  return entries
    .filter((entry) => isRegistryMatch({ entry, words }))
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

    const more = rows.length - MAX_ROWS
    const footer = more > 0 ? [`and ${more} more. Add a word to narrow the search.`] : []
    logTable({
      header: ['ID', 'VERSION', 'DESCRIPTION'],
      rows: rows.slice(0, MAX_ROWS).map((row) => [row.installed ? `${row.id} (installed)` : row.id, row.version, row.description]),
      footer,
    })
  } catch (error) {
    logError(getErrorMessage(error))
    process.exitCode = exitCodeOf(error)
  }
}
