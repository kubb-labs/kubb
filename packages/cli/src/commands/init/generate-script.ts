import path from 'node:path'
import { isRecord, read, write } from '@internals/utils'

/** Minimal shape of `package.json` fields read during detection. */
type PackageJson = {
  /** The `packageManager` field from `package.json` (e.g. `"pnpm@9.0.0"`). */
  packageManager?: string
  scripts?: Record<string, string>
}

function pickStringValues(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

async function readPackageJson(cwd: string): Promise<PackageJson> {
  try {
    const parsed: unknown = JSON.parse(await read(path.join(cwd, 'package.json')))
    if (!isRecord(parsed)) return {}

    return {
      ...(typeof parsed.packageManager === 'string' && { packageManager: parsed.packageManager }),
      ...(isRecord(parsed.scripts) && { scripts: pickStringValues(parsed.scripts) }),
    }
  } catch {
    return {}
  }
}

/** Adds `"generate": "kubb generate"` to the `package.json` scripts at `cwd`. Returns `false`, and changes nothing, when a `generate` script exists. */
export async function addGenerateScript(cwd: string): Promise<boolean> {
  const file = path.join(cwd, 'package.json')
  const source = await read(file)
  const parsed: unknown = JSON.parse(source)
  const packageJson = isRecord(parsed) ? parsed : {}
  const scripts = isRecord(packageJson.scripts) ? packageJson.scripts : {}
  if (scripts.generate !== undefined) return false
  const indent = source.match(/^[ \t]+/m)?.[0] ?? '  '
  const updated = { ...packageJson, scripts: { ...scripts, generate: 'kubb generate' } }
  await write(file, JSON.stringify(updated, null, indent))
  return true
}

/** Reads the `generate` script from the `package.json` at `cwd`. */
export async function generateScript(cwd: string): Promise<string | undefined> {
  return (await readPackageJson(cwd)).scripts?.generate
}
