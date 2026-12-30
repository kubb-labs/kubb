import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { createRootPattern, emptyDir, isPathInside, isRealPathInside, listAllFiles, listFiles, read, readIfExists, toPosixPath, write, writeRaw } from './fs.ts'

const rwTestDir = path.join(os.tmpdir(), 'kubb-test-read-write')
const rwFilePath = path.join(rwTestDir, 'helloWorld.js')

describe('read / write', () => {
  beforeAll(async () => {
    await mkdir(rwTestDir, { recursive: true })
  })

  afterAll(async () => {
    await rm(rwTestDir, { recursive: true, force: true })
  })

  test('write ends the file with a single newline, like prettier and oxfmt do', async () => {
    await write(rwFilePath, `export const hallo = 'world'\n\n`)

    expect(await read(rwFilePath)).toBe(`export const hallo = 'world'\n`)
  })

  test('write does not rewrite a file a formatter already ended with a newline', async () => {
    const text = `export const hallo = 'world'`
    await writeFile(rwFilePath, `${text}\n`, { encoding: 'utf-8' })

    expect(await write(rwFilePath, text)).toBeNull()
    expect(await read(rwFilePath)).toBe(`${text}\n`)
  })

  test('write creates a missing directory, and recreates one that disappeared', async () => {
    const nested = path.join(rwTestDir, 'nested', 'deep', 'file.ts')
    await write(nested, 'const a = 1')
    await rm(path.join(rwTestDir, 'nested'), { recursive: true, force: true })

    await write(nested, 'const a = 1')

    expect(await read(nested)).toBe('const a = 1\n')
  })

  test('readIfExists returns the content, or null for a missing file or a directory', async () => {
    await writeRaw(rwFilePath, 'const a = 1\n')

    expect(await readIfExists(rwFilePath)).toBe('const a = 1\n')
    expect(await readIfExists(path.join(rwTestDir, 'missing', 'file.ts'))).toBeNull()
    expect(await readIfExists(rwTestDir)).toBeNull()
  })

  test('read rejects for a missing file', async () => {
    await expect(read(path.join(rwTestDir, 'missing.ts'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('write returns undefined for empty/whitespace data', async () => {
    expect(await write(rwFilePath, '   ')).toBeNull()
  })

  it('write performs sanity check when enabled', async () => {
    const text = `export const hallo = 'world with sanity'`

    expect(await write(rwFilePath, text, { sanity: true })).toBe(`${text}\n`)
  })
})

describe('listFiles', () => {
  const directory = path.join(os.tmpdir(), 'kubb-test-list-files')
  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  test('returns relative file paths and excludes directories, hidden files, and symlinks', async () => {
    await writeRaw(path.join(directory, 'nested', 'output.ts'), '')
    await writeRaw(path.join(directory, '.hidden'), 'hidden')
    await mkdir(path.join(directory, 'empty'))
    await symlink(path.join(directory, 'nested', 'output.ts'), path.join(directory, 'link.ts'))
    const files = await Array.fromAsync(listFiles(directory))
    expect(files.toSorted()).toStrictEqual(['nested/output.ts'])
  })

  test('takes in hidden files and folders with dot', async () => {
    await writeRaw(path.join(directory, 'nested', 'output.ts'), '')
    await writeRaw(path.join(directory, '.hidden'), 'hidden')
    await writeRaw(path.join(directory, '.kubb', 'fetch.ts'), '')
    const files = await Array.fromAsync(listFiles(directory, { dot: true }))
    expect(files.toSorted()).toStrictEqual(['.hidden', '.kubb/fetch.ts', 'nested/output.ts'])
  })
})

describe('listAllFiles', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'kubb-test-list-all-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('lists hidden files too, since output.clean deletes them', async () => {
    await writeRaw(path.join(directory, 'gen', 'pet.ts'), 'export {}')
    await writeRaw(path.join(directory, 'gen', '.kubb', 'fetch.ts'), 'export {}')

    expect((await listAllFiles(path.join(directory, 'gen'))).toSorted()).toStrictEqual(['.kubb/fetch.ts', 'pet.ts'])
  })

  it('returns an empty list for a directory that does not exist', async () => {
    expect(await listAllFiles(path.join(directory, 'missing'))).toStrictEqual([])
  })
})

describe('emptyDir', () => {
  let directory: string

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'kubb-test-empty-dir-'))
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('moves the directory aside and deletes it in the background', async () => {
    await writeRaw(path.join(directory, 'gen', 'a.ts'), 'const a = 1')

    await emptyDir(path.join(directory, 'gen'))

    expect(await readIfExists(path.join(directory, 'gen', 'a.ts'))).toBeNull()
    await vi.waitFor(async () => expect(await readdir(directory)).toStrictEqual([]))
  })

  it('removes trash a previous run left behind', async () => {
    await writeRaw(path.join(directory, '.gen.kubb-old-1-1', 'stale.ts'), 'const s = 1')
    await writeRaw(path.join(directory, 'gen', 'a.ts'), 'const a = 1')

    await emptyDir(path.join(directory, 'gen'))

    await vi.waitFor(async () => expect(await readdir(directory)).toStrictEqual([]))
  })

  it('does nothing for a directory that does not exist', async () => {
    await emptyDir(path.join(directory, 'missing'))

    expect(await readdir(directory)).toStrictEqual([])
  })
})

describe('toPosixPath', () => {
  it('converts backslash separators to forward slashes', () => {
    expect(toPosixPath('C:\\repo\\src\\gen\\types\\pet.ts')).toBe('C:/repo/src/gen/types/pet.ts')
  })
})

describe('createRootPattern', () => {
  it('matches a Windows root with either separator and in any letter case', () => {
    const pattern = createRootPattern({ root: 'C:\\proj\\app', pathApi: path.win32 })

    expect('C:\\proj\\app\\src c:/proj/app/gen C:\\proj\\application'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      'src gen C:\\proj\\application',
    )
  })

  it('leaves a path alone that only holds the root as a part of a longer name', () => {
    const pattern = createRootPattern({ root: '/proj/app', pathApi: path.posix })

    expect('/proj/application/x /home/proj/app /proj/app. /proj/app.bak'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      '/proj/application/x /home/proj/app .. /proj/app.bak',
    )
  })

  it('returns no pattern for a filesystem root, which would match every separator', () => {
    expect(createRootPattern({ root: '/', pathApi: path.posix })).toBeUndefined()
  })
})

describe('isPathInside', () => {
  it('returns false when the path escapes the parent', () => {
    expect(isPathInside('../other', '.')).toBe(false)
    expect(isPathInside('/repo/gen-extra', '/repo/gen')).toBe(false)
  })

  it('resolves relative and dot inputs before comparing', () => {
    expect(isPathInside('./src/gen', '.')).toBe(true)
    expect(isPathInside('.', './src/gen')).toBe(false)
  })

  it('keeps a child whose name starts with two dots inside', () => {
    expect(isPathInside('/repo/gen/..cache', '/repo/gen')).toBe(true)
    expect(isPathInside('/repo/gen/../x', '/repo/gen')).toBe(false)
  })
})

describe('isRealPathInside', () => {
  it('follows symlinks, and fails closed on a dangling one', async () => {
    const base = await mkdtemp(path.join(os.tmpdir(), 'kubb-real-inside-'))
    const outside = await mkdtemp(path.join(os.tmpdir(), 'kubb-real-outside-'))
    try {
      await mkdir(path.join(base, 'src'))
      await symlink(outside, path.join(base, 'linked'), 'dir')
      await symlink(path.join(outside, 'gone'), path.join(base, 'dangling'), 'dir')

      // `isPathInside` only compares the text, so it lets the link through.
      expect(isPathInside(path.join(base, 'linked/spec.yaml'), base)).toBe(true)
      await expect(isRealPathInside({ target: path.join(base, 'linked/spec.yaml'), base })).resolves.toBe(false)
      await expect(isRealPathInside({ target: path.join(base, 'dangling/spec.yaml'), base })).resolves.toBe(false)
      await expect(isRealPathInside({ target: path.join(base, 'src/missing/spec.yaml'), base })).resolves.toBe(true)
      await expect(isRealPathInside({ target: path.join(base, '../spec.yaml'), base })).resolves.toBe(false)
    } finally {
      await rm(base, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})
