import { hash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { CommandError } from 'gunshi'
import { exitCodeOf, logOutro, logTable, resolveKubbDir } from '@kubb/core/internal/terminal'
import { getErrorMessage, isPathInside } from '@internals/utils'
import { getWorkerStatus, type WorkerStatus } from '../../background.ts'
import { readCredentialFile } from '../../credentials.ts'

export type StudioProjectRow = {
  /**
   * The project folder, absent for a credential saved before Kubb stored it.
   */
  project?: string | undefined
  runnerId: string
  organizationSlug?: string | undefined
  studioUrl: string
  worker: WorkerStatus
}

/** How long a worker has run, such as `2h 14m`, `5m` or `40s`. */
export function formatUptime(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return `${Math.max(0, Math.floor(ms / 1000))}s`
  if (minutes < 60) return `${minutes}m`

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

const tilde = (file: string) => (isPathInside(file, homedir()) ? `~${file.slice(homedir().length)}` : file)

/**
 * Every project on this machine with a stored Kubb Studio pairing, with its runner and background
 * worker. Reads the credential files in `KUBB_HOME/projects` without the keychain.
 */
export async function listStudioProjects(): Promise<Array<StudioProjectRow>> {
  const root = resolveKubbDir('projects')
  const folders = await readdir(root, { withFileTypes: true }).catch(() => [])

  const rows = await Promise.all(
    folders
      .filter((folder) => folder.isDirectory())
      .map(async ({ name }): Promise<StudioProjectRow | undefined> => {
        const home = path.join(root, name)
        const stored = await readCredentialFile(home)
        // No check on the token: it is in the keychain where there is one.
        if (typeof stored?.runnerId !== 'string' || typeof stored.studioUrl !== 'string') return undefined

        // An older credential has no `project`, but its saved permissions are keyed by the project folder.
        const project = stored.project ?? Object.keys(stored.projects ?? {}).find((folder) => hash('sha256', folder) === name)
        return {
          project,
          runnerId: stored.runnerId,
          organizationSlug: stored.organizationSlug,
          studioUrl: stored.studioUrl,
          worker: await getWorkerStatus(home),
        }
      }),
  )

  return rows.filter((row) => row !== undefined).toSorted((a, b) => (a.project ?? '').localeCompare(b.project ?? ''))
}

/** The table cells for each project, in the column order of {@link run}. */
export function formatStudioRows(rows: ReadonlyArray<StudioProjectRow>, now = Date.now()): Array<Array<string>> {
  return rows.map(({ project, runnerId, organizationSlug, studioUrl, worker }) => [
    project ? tilde(project) : '-',
    runnerId,
    organizationSlug ?? '-',
    studioUrl,
    worker.state,
    worker.running && worker.pid ? String(worker.pid) : '-',
    worker.running && worker.startedAt ? formatUptime(now - worker.startedAt) : '-',
  ])
}

/** Prints the paired projects as a table, unless `json`, and returns them for a caller that prints them itself, as `--json` does. */
export async function run({ json = false }: { json?: boolean | undefined } = {}): Promise<Array<StudioProjectRow>> {
  const rows = await listStudioProjects().catch((error: unknown) => {
    // An expected failure, such as a credential folder that cannot be read: its message, without a stack trace.
    throw new CommandError(getErrorMessage(error), { code: 'list_failed', exitCode: exitCodeOf(error) })
  })
  if (json) return rows
  if (!rows.length) {
    logOutro('No projects are paired with Kubb Studio. Run `kubb studio start` in a project to pair it.')
    return rows
  }

  logTable({ header: ['PROJECT', 'RUNNER', 'ORG', 'STUDIO', 'WORKER', 'PID', 'UPTIME'], rows: formatStudioRows(rows) })

  return rows
}
