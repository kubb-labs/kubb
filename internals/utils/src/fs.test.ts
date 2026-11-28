import { chmod, lstat, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, test, vi } from 'vitest'

const fsPromises = vi.hoisted(() => ({ writeFile: undefined as unknown as ReturnType<typeof vi.fn> }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>()
  fsPromises.writeFile = vi.fn(original.writeFile)
  return { ...original, writeFile: fsPromises.writeFile }
})
import { isPathInside, isRealPathInside, listFiles, read, readIfExists, toPosixPath, write, writeAtomic, writeRaw } from './fs.ts'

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

describe('writeAtomic', () => {
  const dir = path.join(os.tmpdir(), 'kubb-test-write-atomic')

  beforeAll(async () => {
    await mkdir(dir, { recursive: true })
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('replaces the file verbatim, keeps its mode, and leaves no temporary file', async () => {
    const file = path.join(dir, 'kubb.config.ts')
    await writeFile(file, 'old')
    await chmod(file, 0o640)

    await writeAtomic(file, '  new\n\n')

    expect(await read(file)).toBe('  new\n\n')
    expect((await stat(file)).mode & 0o777).toBe(0o640)
    expect(await readdir(dir)).toStrictEqual(['kubb.config.ts'])
  })

  it('leaves the old file whole and cleans up when the rename fails', async () => {
    // A folder at the target path makes the rename fail after the temporary file was written.
    const target = path.join(dir, 'blocked')
    await mkdir(path.join(target, 'inside'), { recursive: true })

    await expect(writeAtomic(target, 'content')).rejects.toThrow()

    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toStrictEqual([])
  })

  it('writes through a symlink and keeps the link', async () => {
    const target = path.join(dir, 'real.config.ts')
    const link = path.join(dir, 'linked.config.ts')
    await writeFile(target, 'old')
    await symlink(target, link)

    await writeAtomic(link, 'new')

    expect((await lstat(link)).isSymbolicLink()).toBe(true)
    expect(await read(target)).toBe('new')
  })

  it('creates the temporary file with the mode of the file it replaces', async () => {
    const file = path.join(dir, 'private.config.ts')
    await writeFile(file, 'old')
    await chmod(file, 0o600)
    fsPromises.writeFile.mockClear()

    await writeAtomic(file, 'new')

    expect(fsPromises.writeFile).toHaveBeenCalledWith(
      expect.stringMatching(/\.private\.config\.ts\..+\.tmp$/),
      'new',
      expect.objectContaining({ mode: 0o600, flag: 'wx' }),
    )
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('keeps a symlink whose target does not exist yet, and creates the target', async () => {
    await mkdir(path.join(dir, 'targets'), { recursive: true })
    const link = path.join(dir, 'dangling.config.ts')
    await symlink('targets/missing.config.ts', link)

    await writeAtomic(link, 'created')

    expect((await lstat(link)).isSymbolicLink()).toBe(true)
    expect(await read(path.join(dir, 'targets/missing.config.ts'))).toBe('created')
  })

  it('creates missing parent folders', async () => {
    const file = path.join(dir, 'nested', 'kubb-lock.json')

    await writeAtomic(file, '{}\n')

    expect(await read(file)).toBe('{}\n')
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
})

describe('toPosixPath', () => {
  it('converts backslash separators to forward slashes', () => {
    expect(toPosixPath('C:\\repo\\src\\gen\\types\\pet.ts')).toBe('C:/repo/src/gen/types/pet.ts')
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
