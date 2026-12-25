import { hash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { isRecord, toPosixPath } from '@internals/utils'
import type { LockfileRecord } from './lockfile.ts'
import { findPackageRoots, type LockfileInputs } from './lockfileInputs.ts'
import { resolveCacheDir } from './storages/cacheStorage.ts'

// Bumped when the stored shape changes, so an older cache is discarded instead of misread.
const CACHE_VERSION = 1

/**
 * What a config last generated from, with what `kubb-lock.json` then recorded for the files it generated.
 */
export type RecordedInputs = LockfileInputs & LockfileRecord

/**
 * Where a config generates: its `root`, and the `name` its inputs are recorded under.
 */
export type InputsLocation = { root: string; name: string }

const isStrings = (value: unknown): value is Array<string> => Array.isArray(value) && value.every((item) => typeof item === 'string')

const isRecordedInputs = (value: unknown): value is RecordedInputs =>
  isRecord(value) && typeof value.hash === 'string' && typeof value.record === 'string' && isStrings(value.sources) && isStrings(value.files)

// In the cache of the nearest folder with a `package.json`, so it is never committed: the hash holds the installed
// version of every dependency. Several roots can share that folder, so the key starts with the path from it to `root`.
// One file per config, so two runs that record different configs at once never write the same file.
async function locate({ root, name }: InputsLocation): Promise<{ file: string; key: string } | null> {
  const [nearest] = await findPackageRoots(root)
  if (!nearest) return null

  // As JSON, so a `:` or a `/` in a name cannot make two configs share a key.
  const key = JSON.stringify([toPosixPath(relative(nearest.dir, root)), name])
  return { file: join(resolveCacheDir(nearest.dir), 'inputs', `${hash('sha256', key)}.json`), key }
}

/**
 * What the config called `name` last generated from at `root`. `undefined` when no run recorded it on this machine.
 */
export async function readRecordedInputs(location: InputsLocation): Promise<RecordedInputs | undefined> {
  try {
    const found = await locate(location)
    if (!found) return undefined

    const data: unknown = JSON.parse(await readFile(found.file, 'utf8'))
    if (!isRecord(data) || data.version !== CACHE_VERSION || data.key !== found.key) return undefined

    return isRecordedInputs(data.inputs) ? data.inputs : undefined
  } catch {
    return undefined
  }
}

/**
 * Records what the config called `name` generated from at `root`, and drops that record when `inputs` is `null`.
 */
export async function writeRecordedInputs({ inputs, ...location }: InputsLocation & { inputs: RecordedInputs | null }): Promise<void> {
  try {
    const found = await locate(location)
    if (!found) return
    if (!inputs) return await rm(found.file, { force: true })

    // Written beside the file and renamed over it, so a reader never sees half a record.
    const draft = `${found.file}.${process.pid}.${randomUUID()}.tmp`
    await mkdir(dirname(found.file), { recursive: true })
    await writeFile(draft, `${JSON.stringify({ version: CACHE_VERSION, key: found.key, inputs }, null, 2)}\n`)
    await rename(draft, found.file).catch(async (error: unknown) => {
      await rm(draft, { force: true })
      throw error
    })
  } catch {
    /* the record is an optimization, so a failed write must not fail a finished build */
  }
}
