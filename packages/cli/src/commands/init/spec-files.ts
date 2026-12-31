import fs from 'node:fs'
import { glob } from 'node:fs/promises'
import path from 'node:path'
import { toPosixPath } from '@internals/utils'

const SPEC_FILE = /^(openapi|swagger)[\w.-]*\.(ya?ml|json)$/i
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage'])

/**
 * Finds OpenAPI spec files up to `depth` folders below `cwd`, shallowest first, as `./`-relative
 * paths. Skips hidden and build folders without walking them and returns at most `limit` files.
 */
export async function findSpecFiles(cwd: string, { depth = 3, limit = 20 }: { depth?: number; limit?: number } = {}): Promise<Array<string>> {
  const found: Array<string> = []
  const pattern = `{${Array.from({ length: depth + 1 }, (_, level) => '*/'.repeat(level)).join(',')}}*`
  // The extension stays out of the pattern so SPEC_FILE matches it case-insensitively. Dot folders are skipped by default.
  const files = glob(pattern, { cwd, exclude: (file) => file.split(path.sep).some((segment) => SKIPPED_DIRS.has(segment)) })
  for await (const file of files) if (SPEC_FILE.test(path.basename(file))) found.push(toPosixPath(file))
  return found
    .toSorted((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .slice(0, limit)
    .map((file) => `./${file}`)
}

/** The spec version and operation count, when the file states them. */
export type SpecInfo = { version?: string | undefined; operations?: number | undefined }

const SPEC_HEAD_BYTES = 256 * 1024
const METHOD = '(?:get|put|post|delete|options|head|patch|trace)'

/**
 * Reads the OpenAPI or Swagger version and counts the operations from the first 256 KB of the
 * file, so a large spec is never parsed. The count is left out when the file is longer.
 */
export async function readSpecInfo(file: string): Promise<SpecInfo> {
  const handle = await fs.promises.open(file)
  try {
    const buffer = Buffer.alloc(SPEC_HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, SPEC_HEAD_BYTES, 0)
    const head = buffer.toString('utf-8', 0, bytesRead)
    const complete = bytesRead < SPEC_HEAD_BYTES
    const version = head.match(/^\s*["']?(?:openapi|swagger)["']?\s*:\s*["']?(\d[\d.]*)/m)?.[1]
    // shortcut: counts method keys at any depth, so a schema property named `get` counts too; use the adapter when that matters.
    const methods = new RegExp(`^\\s*["']?${METHOD}["']?\\s*:\\s*(?:\\{|$)`, 'gm')
    return { version, operations: complete ? (head.match(methods)?.length ?? 0) : undefined }
  } finally {
    await handle.close()
  }
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//.test(value)
}
