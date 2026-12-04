import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { stagingStorage } from './generationRun.ts'

const cleanups: Array<string> = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function staging() {
  const root = await mkdtemp(join(tmpdir(), 'kubb-staging-root-'))
  const directory = await mkdtemp(join(tmpdir(), 'kubb-staging-out-'))
  cleanups.push(root, directory)
  return { root, directory, storage: stagingStorage({ root, directory }) }
}

describe('stagingStorage', () => {
  it('writes a file of the project into the staging folder, at the same relative path', async () => {
    const { root, directory, storage } = await staging()

    await storage.writeItem(join(root, 'src/gen/pet.ts'), 'export const pet = 1')

    expect(await readFile(join(directory, 'src/gen/pet.ts'), 'utf8')).toBe('export const pet = 1\n')
    await expect(storage.readItem('src/gen/pet.ts')).resolves.toBe('export const pet = 1\n')
  })

  it.each([
    ['a relative path that climbs out', '../outside.ts'],
    ['an absolute path elsewhere', '/etc/passwd'],
  ])('refuses %s, outside the project root', async (_label, key) => {
    const { storage } = await staging()
    // The check can throw before a promise exists, so each call runs inside one.
    const attempt = async (run: () => Promise<unknown>) => run()

    await expect(attempt(() => storage.writeItem(key, 'x'))).rejects.toThrow('Output path escapes the project root')
    await expect(attempt(() => storage.readItem(key))).rejects.toThrow('Output path escapes the project root')
    await expect(attempt(() => storage.removeItem(key))).rejects.toThrow('Output path escapes the project root')
  })

  it('leaves the staging folder alone when asked to empty everything', async () => {
    const { root, directory, storage } = await staging()
    await storage.writeItem(join(root, 'a.ts'), 'a')

    await storage.empty()

    expect(await readFile(join(directory, 'a.ts'), 'utf8')).toBe('a\n')
  })
})
