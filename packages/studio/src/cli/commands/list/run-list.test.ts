import { hash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startWorkerServer } from '../../background.ts'
import type { WorkerServerResult } from '../../background.ts'
import { getProjectRoot } from '../../credentials.ts'
import { formatStudioRows, formatUptime, listStudioProjects, run } from './run-list.ts'

let home: string
let worker: WorkerServerResult | undefined

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-studio-list-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  if (worker && !('existing' in worker)) await worker.close()
  worker = undefined
  vi.unstubAllEnvs()
  await rm(home, { recursive: true, force: true })
})

async function saveCredential(project: string, credential: Record<string, unknown>) {
  const folder = path.join(home, 'projects', hash('sha256', project))
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'credentials.json'), JSON.stringify(credential))
}

describe('formatUptime', () => {
  it.each([
    [-5_000, '0s'],
    [5 * 60_000, '5m'],
  ])('formats %i ms as %s', (ms, expected) => {
    expect(formatUptime(ms)).toBe(expected)
  })
})

describe('listStudioProjects', () => {
  it('lists every paired project with its worker, and skips folders without a credential', async () => {
    const current = getProjectRoot()
    const older = path.join(tmpdir(), 'older-project')
    // No token in the file: the keychain holds it.
    await saveCredential(current, { studioUrl: 'https://studio.kubb.dev', runnerId: 'runner-1', runnerSlug: 'a', project: current })
    // Saved before Kubb stored `project`: the permissions key names the folder.
    await saveCredential(older, { studioUrl: 'http://localhost:3000', token: 't2', runnerId: 'runner-2', runnerSlug: 'b', projects: { [older]: {} } })
    await saveCredential(path.join(tmpdir(), 'unpaired'), { token: '' })
    await mkdir(path.join(home, 'projects', 'empty'), { recursive: true })

    worker = await startWorkerServer({ shutdown: new AbortController() })
    if ('existing' in worker) throw new Error('Expected to own the worker')
    await worker.state('connected')

    const rows = await listStudioProjects()

    expect(
      rows.map(({ project, runnerId, studioUrl, worker: status }) => ({ project, runnerId, studioUrl, state: status.state, running: status.running })),
    ).toStrictEqual(
      [
        { project: current, runnerId: 'runner-1', studioUrl: 'https://studio.kubb.dev', state: 'connected', running: true },
        { project: older, runnerId: 'runner-2', studioUrl: 'http://localhost:3000', state: 'stopped', running: false },
      ].toSorted((a, b) => a.project.localeCompare(b.project)),
    )
  })

  it('returns nothing when no project is paired', async () => {
    expect(await listStudioProjects()).toStrictEqual([])
  })
})

describe('run', () => {
  it('returns the projects and prints nothing with json', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    expect(await run({ json: true })).toStrictEqual([])
    expect(log).not.toHaveBeenCalled()
  })
})

describe('formatStudioRows', () => {
  it('shows a running worker with its PID and uptime, and a dash for what is unknown', () => {
    const project = path.join(homedir(), 'code', 'petstore')

    expect(
      formatStudioRows(
        [
          {
            project,
            runnerId: 'runner-1',
            organizationSlug: 'acme',
            studioUrl: 'https://studio.kubb.dev',
            worker: { running: true, state: 'connected', pid: 42, startedAt: 1_000 },
          },
          { runnerId: 'runner-2', studioUrl: 'http://localhost:3000', worker: { running: false, state: 'authentication required' } },
        ],
        1_000 + 90 * 60_000,
      ),
    ).toStrictEqual([
      [`~${path.sep}code${path.sep}petstore`, 'runner-1', 'acme', 'https://studio.kubb.dev', 'connected', '42', '1h 30m'],
      ['-', 'runner-2', '-', 'http://localhost:3000', 'authentication required', '-', '-'],
    ])
  })
})
