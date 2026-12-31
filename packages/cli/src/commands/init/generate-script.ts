import path from 'node:path'
import { isRecord, read, write } from '@internals/utils'

/** Minimal shape of `package.json` fields read during detection. */
type PackageJson = {
  /** The `packageManager` field from `package.json` (e.g. `"pnpm@9.0.0"`). */
  packageManager?: string
  scripts?: Record<string, string>
}

// A `package.json` can hold any JSON, such as `null`, and `scripts` any value.
function toPackageJson(value: unknown): PackageJson {
  if (!isRecord(value)) return {}
  return isRecord(value['scripts']) ? value : { ...value, scripts: {} }
}

async function readPackageJson(cwd: string): Promise<PackageJson> {
  try {
    return toPackageJson(JSON.parse(await read(path.join(cwd, 'package.json'))))
  } catch {
    return {}
  }
}

/** Adds `"generate": "kubb generate"` to the `package.json` scripts at `cwd`. Returns `false`, and changes nothing, when a `generate` script exists. */
export async function addGenerateScript(cwd: string): Promise<boolean> {
  const file = path.join(cwd, 'package.json')
  const source = await read(file)
  const packageJson = toPackageJson(JSON.parse(source))
  if (packageJson.scripts?.generate !== undefined) return false
  const indent = source.match(/^[ \t]+/m)?.[0] ?? '  '
  const updated = { ...packageJson, scripts: { ...packageJson.scripts, generate: 'kubb generate' } }
  await write(file, JSON.stringify(updated, null, indent))
  return true
}

/** Reads the `generate` script from the `package.json` at `cwd`. */
export async function generateScript(cwd: string): Promise<string | undefined> {
  return (await readPackageJson(cwd)).scripts?.generate
}
