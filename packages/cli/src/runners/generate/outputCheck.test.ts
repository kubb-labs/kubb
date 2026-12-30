import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Config } from '@kubb/core'
import { afterEach, describe, expect, it } from 'vitest'
import type { FileChange } from '@internals/shared'
import { addDeletedFiles } from './outputCheck.ts'

describe('addDeletedFiles', () => {
  let root: string

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true })
  })

  it('matches a generated path whatever separator a plugin recorded it with', async () => {
    root = await mkdtemp(join(tmpdir(), 'kubb-check-'))
    await writeFile(join(root, 'index.ts'), 'export {}\n')
    await writeFile(join(root, 'pet.ts'), 'export {}\n')
    await writeFile(join(root, 'extra.ts'), 'export {}\n')
    const origin = { config: { output: { path: '.' } } as Config, root }
    // The barrel plugin records POSIX paths, other plugins the native form.
    const generated = new Set([join(root, 'index.ts').replaceAll('\\', '/'), join(root, 'pet.ts').replaceAll('/', '\\')])
    const stale: Array<FileChange> = []

    await addDeletedFiles({ origin, generated, stale })

    expect(stale.map((file) => file.path)).toEqual(['extra.ts'])
  })
})
