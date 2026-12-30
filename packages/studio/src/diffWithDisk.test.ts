import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { diffWithDisk, type DiffWithDiskOptions } from './diffWithDisk.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kubb-diff-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/** Writes `files` below the root, keyed by relative path. */
async function seed(files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
}

/** Compares `generated`, keyed by absolute path, with the files below the root. */
function diff({
  generated,
  clean = false,
  ...options
}: Pick<DiffWithDiskOptions, 'ignoreFormatting'> & { generated: Record<string, string>; clean?: boolean }) {
  return diffWithDisk({
    root,
    cleanDir: clean ? join(root, 'gen') : undefined,
    paths: new Set(Object.keys(generated)),
    readGenerated: (path) => generated[path] ?? null,
    ...options,
  })
}

describe('diffWithDisk', () => {
  it('compares each generated file with disk, and lists the files `clean` would delete', async () => {
    await seed({ 'gen/pet.ts': 'a\nb\nc', 'gen/tag.ts': 'same', 'gen/legacy.ts': 'old\n', 'gen/.kubb/fetch.ts': '\n\nd' })
    const generated = { [join(root, 'gen/pet.ts')]: 'a\nB\nc\nd', [join(root, 'gen/tag.ts')]: 'same', [join(root, 'gen/toy.ts')]: 'new' }

    expect(await diff({ generated, clean: true })).toStrictEqual([
      { path: 'gen/.kubb/fetch.ts', status: 'deleted', additions: 0, deletions: 3 },
      { path: 'gen/legacy.ts', status: 'deleted', additions: 0, deletions: 1 },
      { path: 'gen/pet.ts', status: 'modified', additions: 2, deletions: 1 },
      { path: 'gen/toy.ts', status: 'added', additions: 1, deletions: 0 },
    ])
    expect((await diff({ generated })).map((file) => file.status)).toStrictEqual(['modified', 'added'])
  })

  it('matches a generated path whatever separator a plugin recorded it with', async () => {
    await seed({ 'gen/index.ts': 'export {}\n', 'gen/pet.ts': 'export {}\n', 'gen/extra.ts': 'export {}\n' })
    // The barrel plugin records POSIX paths, other plugins the native form.
    const generated = { [join(root, 'gen/index.ts').replaceAll('\\', '/')]: 'export {}', [join(root, 'gen/pet.ts').replaceAll('/', '\\')]: 'export {}' }

    const changes = await diff({ generated, clean: true })

    expect(changes.map((file) => file.path)).toStrictEqual(['gen/extra.ts'])
  })

  it.each([
    [
      'quotes, semicolons, and spaces',
      `import { a } from './a'\nexport const pet = {name:'cat'}`,
      `import { a } from "./a";\nexport const pet = { name: "cat" };\n`,
    ],
    ['a union over several lines', `export type Status = 'available' | 'pending'`, `export type Status =\n  | "available"\n  | "pending";\n`],
    ['a trailing comma', `const query = [a, b]`, `const query = [\n  a,\n  b,\n];\n`],
    ['parentheses around a body', `const url = () => (part ? a : b)`, `const url = () => part ? a : b\n`],
    ['an escaped quote', `const text = 'it\\'s'`, `const text = "it's";\n`],
  ])('treats a file with other %s as unchanged with ignoreFormatting', async (_name, generated, stored) => {
    await seed({ 'gen/pet.ts': stored })
    const files = { [join(root, 'gen/pet.ts')]: generated }

    expect(await diff({ generated: files, ignoreFormatting: true })).toStrictEqual([])
    expect(await diff({ generated: files })).toHaveLength(1)
  })

  it('counts only the lines whose code changed with ignoreFormatting', async () => {
    await seed({ 'gen/pet.ts': 'export type Pet = {\n  id: number;\n  name: string;\n};\n' })
    const generated = { [join(root, 'gen/pet.ts')]: 'export type Pet = {\n  id: string\n  name: string\n}' }

    expect(await diff({ generated, ignoreFormatting: true })).toStrictEqual([{ path: 'gen/pet.ts', status: 'modified', additions: 1, deletions: 1 }])
  })
})
