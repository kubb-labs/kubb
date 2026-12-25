import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { isRecord, toPosixPath } from '@internals/utils'
import type { LockfileRecord } from './lockfile.ts'
import { findPackageRoots, type LockfileInputs } from './lockfileInputs.ts'

// Bumped when the stored shape changes, so an older cache is discarded instead of misread.
const CACHE_VERSION = 1

// Under `node_modules`, so it is never committed: the hash holds the installed version of every dependency.
export const INPUTS_CACHE_PATH = 'node_modules/.cache/kubb/inputs.json'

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

// In the nearest folder with a `package.json`, which several roots can share, so the key holds the way to `root`.
async function locate({ root, name }: InputsLocation): Promise<{ file: string; key: string } | null> {
  const [nearest] = await findPackageRoots(root)
  if (!nearest) return null

  return { file: join(nearest.dir, INPUTS_CACHE_PATH), key: `${toPosixPath(relative(nearest.dir, root))}:${name}` }
}

async function readEntries(file: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'))

    return isRecord(data) && data.version === CACHE_VERSION && isRecord(data.inputs) ? data.inputs : {}
  } catch {
    return {}
  }
}

/**
 * What the config called `name` last generated from at `root`. `undefined` when no run recorded it on this machine.
 */
export async function readRecordedInputs(location: InputsLocation): Promise<RecordedInputs | undefined> {
  const found = await locate(location)
  if (!found) return undefined

  const entries = await readEntries(found.file)
  const entry = Object.hasOwn(entries, found.key) ? entries[found.key] : undefined
  return isRecordedInputs(entry) ? entry : undefined
}

/**
 * Records what the config called `name` generated from at `root`, and drops that record when `inputs` is `null`.
 */
export async function writeRecordedInputs({ inputs, ...location }: InputsLocation & { inputs: RecordedInputs | null }): Promise<void> {
  try {
    const found = await locate(location)
    if (!found) return

    const entries = await readEntries(found.file)
    if (!inputs && !Object.hasOwn(entries, found.key)) return
    delete entries[found.key]
    if (inputs) entries[found.key] = inputs

    await mkdir(dirname(found.file), { recursive: true })
    await writeFile(found.file, `${JSON.stringify({ version: CACHE_VERSION, inputs: entries }, null, 2)}\n`)
  } catch {
    /* the record is an optimization, so a failed write must not fail a finished build */
  }
}
