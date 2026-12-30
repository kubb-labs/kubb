import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { readIfExists } from '@internals/utils'
import { ast, type FileNode } from '@kubb/ast'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
import { Hookable } from './hookable.ts'
import type { Config, KubbHooks } from './types.ts'
import { FileManager } from './fileManager.ts'
import type { Lockfile } from './lockfile.ts'
import { createRun } from './run.ts'

// Recorded but real, so a test can count the reads of a write on a temp folder.
vi.mock('@internals/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@internals/utils')>()
  return { ...actual, readIfExists: vi.fn(actual.readIfExists) }
})

const tempDirs: Array<string> = []

afterEach(() => {
  vi.clearAllMocks()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeFile(filePath: string, sourceValue?: string, extra?: Partial<ast.UserFileNode>) {
  return ast.factory.createFile({
    path: filePath,
    baseName: filePath.split('/').pop() as `${string}.${string}`,
    sources: sourceValue ? [ast.factory.createSource({ nodes: [ast.factory.createText(sourceValue)] })] : [],
    imports: [],
    exports: [],
    ...extra,
  })
}

function stubLockfile({ upToDate }: { upToDate: boolean }): Pick<Lockfile, 'matches' | 'add'> & { tracked: Array<string> } {
  const tracked: Array<string> = []

  return {
    tracked,
    matches() {
      return upToDate
    },
    add({ key }) {
      tracked.push(key)
    },
  }
}

function makeFileWithSources(filePath: string, sources: Array<string> = []) {
  return ast.factory.createFile({
    path: filePath,
    baseName: filePath.split('/').pop() as `${string}.${string}`,
    sources: sources.map((value) => ast.factory.createSource({ nodes: [ast.factory.createText(value)] })),
    imports: [],
    exports: [],
  })
}

describe('FileManager', () => {
  describe('add', () => {
    it('merges two files with the same path passed in a single call', () => {
      const manager = new FileManager()
      manager.add(makeFile('/src/foo.ts', 'const a = 1'), makeFile('/src/foo.ts', 'const b = 2'))
      expect(manager.files).toHaveLength(1)
      expect(manager.files[0]?.sources).toHaveLength(2)
    })
  })

  describe('upsert', () => {
    // The incoming file's banner and footer win, so a barrel can clear a plugin banner.
    it('takes the banner and the footer of the incoming file when upserting', () => {
      const manager = new FileManager()
      manager.add(makeFile('/src/index.ts', undefined, { banner: "'use server'", footer: undefined }))
      manager.upsert(makeFile('/src/index.ts', 'const x = 1', { banner: undefined, footer: '// end' }))
      expect(manager.files[0]).toMatchObject({ banner: undefined, footer: '// end' })
    })
  })

  describe('files sorting', () => {
    it.each([
      ['/src/index.py', '/src/types.py'],
      ['C:\\src\\index.ts', 'C:\\src\\types.ts'],
    ])('places a %s barrel last within the same length bucket', (barrel, other) => {
      const manager = new FileManager()
      manager.add(makeFile(barrel), makeFile(other))

      expect(manager.files.map((f) => f.path)).toStrictEqual([other, barrel])
    })

    it('does not treat a file that only starts with index as a barrel', () => {
      const manager = new FileManager()
      manager.add(makeFile('/src/indexes.ts'), makeFile('/src/zzzzzzz.ts'))

      expect(manager.files.map((f) => f.path)).toStrictEqual(['/src/indexes.ts', '/src/zzzzzzz.ts'])
    })
  })

  describe('parse', () => {
    it('joins the source values of a file Kubb does not print as TypeScript', async () => {
      const manager = new FileManager()
      const file = makeFileWithSources('/src/foo.json', ['{', '}'])
      expect(await manager.parse(file)).toBe('{\n\n}')
    })

    it('prints a TypeScript file with its imports, and the extension from the options', async () => {
      const file = ast.factory.createFile({
        path: '/src/foo.ts',
        baseName: 'foo.ts',
        imports: [ast.factory.createImport({ names: [{ name: 'Pet' }], path: '/src/pet.ts', root: '/src/foo.ts' })],
        sources: [ast.factory.createSource({ nodes: [ast.factory.createText('const a: Pet = {}')] })],
      })
      const manager = new FileManager()

      expect(await manager.parse(file)).toBe("import { Pet } from './pet'\n\nconst a: Pet = {}")
      expect(await manager.parse(file, { extension: { '.ts': '.js' } })).toBe("import { Pet } from './pet.js'\n\nconst a: Pet = {}")
    })

    describe('copy', () => {
      let dir: string | undefined

      afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true })
        dir = undefined
      })

      it('lifts the imports of a copied TypeScript template and applies the extension', async () => {
        dir = mkdtempSync(path.join(tmpdir(), 'kubb-copy-'))
        const template = path.join(dir, 'template.ts')
        writeFileSync(template, "import { b } from './b.ts'\nexport const a = b")

        const file = ast.factory.createFile({ path: '/src/client.ts', baseName: 'client.ts', copy: template })

        expect(await new FileManager().parse(file, { extension: { '.ts': '.js' } })).toBe("import { b } from './b.js'\n\nexport const a = b")
      })

      it('wraps copied content Kubb does not print with banner and footer', async () => {
        dir = mkdtempSync(path.join(tmpdir(), 'kubb-copy-'))
        const template = path.join(dir, 'template.json')
        writeFileSync(template, '{ "z": 1 }')

        const manager = new FileManager()
        const file = ast.factory.createFile({ path: '/src/client.json', baseName: 'client.json', copy: template, banner: '/* top */', footer: '/* bottom */' })
        const result = await manager.parse(file)

        expect(result).toBe('/* top */\n{ "z": 1 }\n/* bottom */')
      })

      it('throws a clear error when the file is missing', async () => {
        const manager = new FileManager()
        const file = ast.factory.createFile({ path: '/src/client.ts', baseName: 'client.ts', copy: '/does/not/exist.ts' })

        await expect(manager.parse(file)).rejects.toThrow(/Could not copy file into output/)
      })
    })
  })

  describe('write', () => {
    function makeDir(): string {
      const dir = mkdtempSync(path.join(tmpdir(), 'kubb-write-'))
      tempDirs.push(dir)
      return dir
    }

    function seed(filePath: string, text: string): void {
      mkdirSync(path.dirname(filePath), { recursive: true })
      writeFileSync(filePath, text)
    }

    // Writes `files` and returns how many of them already held their source.
    async function writeAndCount(files: Array<FileNode>): Promise<number | undefined> {
      const run = createRun()
      await new FileManager().write(files, { run })
      run.close()
      const [end] = (await Array.fromAsync(run.events)).flatMap(({ type, data }) => (type === 'kubb:step:done' ? [data] : []))

      return end?.unchanged
    }

    // With no lockfile in play, the bytes on disk decide. A file holding leading whitespace keeps it,
    // so comparing against a trimmed source would rewrite every build.
    it('skips a file that holds a source with leading whitespace, verbatim', async () => {
      const file = path.join(makeDir(), 'a.ts')
      seed(file, '\n/* a.ts */')

      const unchanged = await writeAndCount([makeFileWithSources(file, ['\n/* a.ts */'])])

      expect(unchanged).toBe(1)
      expect(readFileSync(file, 'utf8')).toBe('\n/* a.ts */')
    })

    it('writes every file on a first run, then rewrites only the file that changed', async () => {
      const root = path.join(makeDir(), 'gen')
      const a = path.join(root, 'a.ts')
      const b = path.join(root, 'nested', 'deep', 'b.ts')

      const first = await writeAndCount([makeFileWithSources(a, ['const a = 1']), makeFileWithSources(b, ['const b = 1'])])
      expect(readFileSync(a, 'utf8')).toBe('const a = 1\n')
      expect(readFileSync(b, 'utf8')).toBe('const b = 1\n')

      const mtime = statSync(a).mtimeMs
      const second = await writeAndCount([makeFileWithSources(a, ['const a = 1']), makeFileWithSources(b, ['const b = 2'])])

      expect([first, second]).toStrictEqual([0, 1])
      expect(statSync(a).mtimeMs).toBe(mtime)
      expect(readFileSync(b, 'utf8')).toBe('const b = 2\n')
    })

    it('returns each file with its printed text and touches no file when write is false', async () => {
      const dir = makeDir()
      const file = path.join(dir, 'gen', 'a.ts')
      const hooks = new Hookable<KubbHooks>()
      const processed: Array<string> = []
      hooks.hook('kubb:file:processed', ({ file: { text } }) => {
        processed.push(text)
      })

      const files = await new FileManager().write([makeFileWithSources(file, ['/* a */']), makeFileWithSources(path.join(dir, 'empty.ts'))], {
        write: false,
        hooks,
      })

      expect(files.map(({ path: filePath, text }) => ({ path: filePath, text }))).toStrictEqual([
        { path: file, text: '/* a */' },
        { path: path.join(dir, 'empty.ts'), text: undefined },
      ])
      expect(processed).toStrictEqual(['/* a */'])
      expect(readdirSync(dir)).toStrictEqual([])
    })

    it.each([
      ['a file with text', '/* a */'],
      ['an empty file', ''],
    ])('rejects when the run is canceled while %s prints and write is false', async (_title, printed) => {
      const controller = new AbortController()
      const manager = new FileManager()
      using _spy = vi.spyOn(manager, 'parse').mockImplementation(async () => {
        controller.abort(new Error('canceled'))
        return printed
      })

      await expect(manager.write([makeFileWithSources('a.ts')], { write: false, signal: controller.signal })).rejects.toThrow('canceled')
    })

    it('reports a shared file another config of this run wrote differently, and not one it wrote the same', async () => {
      const reported: Array<Diagnostic> = []
      const shared = { path: '/common', written: new Map<string, string>() }

      await Diagnostics.scope(
        (diagnostic) => reported.push(diagnostic),
        async () => {
          await new FileManager().write([makeFileWithSources('/common/pet.ts', ['/* a */']), makeFileWithSources('/common/name.ts', ['/* a */'])], {
            write: false,
            shared,
          })
          await new FileManager().write([makeFileWithSources('/common/pet.ts', ['/* b */']), makeFileWithSources('/common/name.ts', ['/* a */'])], {
            write: false,
            shared,
          })
        },
      )

      expect(reported).toMatchObject([
        { code: 'KUBB_SHARED_FILE_MISMATCH', severity: 'warning', message: 'Shared files that differ from what another config wrote: /common/pet.ts.' },
      ])
    })

    it('warns about a file written outside output.path and shared.path, and still writes it', async () => {
      const root = makeDir()
      const diagnostics: Array<Diagnostic> = []
      const config = { root, output: { path: './gen' }, shared: { path: './common' } } as Config
      const outside = path.join(root, 'src', 'user.ts')
      const files = [path.join(root, 'gen', 'pet.ts'), path.join(root, 'common', 'name.ts'), outside].map((file) => makeFileWithSources(file, ['/* a */']))

      await Diagnostics.scope(
        (diagnostic) => diagnostics.push(diagnostic),
        () => new FileManager().write(files, { config }),
      )

      expect(diagnostics).toStrictEqual([
        expect.objectContaining({ code: 'KUBB_OUTSIDE_OUTPUT', severity: 'warning', message: expect.stringContaining(`${outside}.`) }),
      ])
      expect(readFileSync(outside, 'utf8')).toContain('/* a */')
    })

    // Every generated file is tracked, so the lockfile lists it whether this run wrote it or not.
    it.each([
      ['writes', 'a file that is not on disk yet, whatever the lockfile says', null, '/* a.ts */\n'],
      ['skips', 'a file the lockfile knows as up to date, and still tracks it', 'formatted', 'formatted'],
    ])('%s %s', async (_verb, _name, stored, expected) => {
      const file = path.join(makeDir(), 'a.ts')
      if (stored !== null) seed(file, stored)
      const lockfile = stubLockfile({ upToDate: true })

      await new FileManager().write([makeFileWithSources(file, ['/* a.ts */'])], { lockfile })

      expect(readFileSync(file, 'utf8')).toBe(expected)
      expect(lockfile.tracked).toStrictEqual([file])
    })

    it('hands each parsed source to kubb:file:processed, including files that already held it', async () => {
      const dir = makeDir()
      seed(path.join(dir, 'a.ts'), '/* a */')
      const hooks = new Hookable<KubbHooks>()
      const processed: Array<string> = []
      hooks.hook('kubb:file:processed', ({ file }) => {
        processed.push(`${file.baseName}:${file.text}`)
      })

      await new FileManager().write([makeFileWithSources(path.join(dir, 'a.ts'), ['/* a */']), makeFileWithSources(path.join(dir, 'b.ts'), ['/* b */'])], {
        hooks,
      })

      expect(processed.toSorted()).toStrictEqual(['a.ts:/* a */', 'b.ts:/* b */'])
    })

    it('reads each file once, and none under a folder that was just cleaned', async () => {
      const dir = makeDir()
      const [a, b, c] = [path.join(dir, 'gen', 'a.ts'), path.join(dir, 'other', 'b.ts'), path.join(dir, 'other', 'c.ts')] as const
      seed(a, '/* old */')
      seed(b, '/* b */')
      const files = [makeFileWithSources(a, ['/* a */']), makeFileWithSources(b, ['/* b */']), makeFileWithSources(c, ['/* c */'])]

      await new FileManager().write(files, {})
      expect(vi.mocked(readIfExists).mock.calls.map(([file]) => file)).toStrictEqual([a, b, c])

      vi.mocked(readIfExists).mockClear()
      await new FileManager().write(files, { cleaned: [path.join(dir, 'gen')] })
      expect(vi.mocked(readIfExists).mock.calls.map(([file]) => file)).toStrictEqual([b, c])
    })

    it('bounds how many files are in flight for a large spec', async () => {
      // Blocks every file for the duration of the test so the in-flight count can be observed.
      const block = new Promise<void>(() => {})
      const started: Array<string> = []
      const hooks = new Hookable<KubbHooks>()
      hooks.hook('kubb:file:processed', async ({ file }) => {
        started.push(file.path)
        await block
      })
      const manager = new FileManager()
      const files = Array.from({ length: 200 }, (_, index) => makeFileWithSources(`f${index}.ts`, [`/* ${index} */`]))

      manager.write(files, { write: false, hooks }).catch(() => {})
      await delay(20)

      // Unbounded `Promise.all(files.map(...))` would have started all 200 files. The pool keeps
      // at most FILE_CONCURRENCY (50) parsed sources in flight at once.
      expect(started.length).toBeLessThan(files.length)
      expect(started.length).toBe(50)
    })
  })
})

describe('FileManager#dispatch', () => {
  it('stores nothing without a result', () => {
    const fileManager = new FileManager()

    fileManager.dispatch({ result: null })

    expect(fileManager.files).toStrictEqual([])
  })

  it('links each source without a pointer to the node it was generated from', () => {
    const fileManager = new FileManager()
    const file = ast.factory.createFile({
      baseName: 'pet.ts',
      path: '/out/pet.ts',
      sources: [
        ast.factory.createSource({ name: 'Pet', nodes: [] }),
        ast.factory.createSource({ name: 'PetStatus', pointer: '#/components/schemas/Pet/properties/status', nodes: [] }),
      ],
    })

    fileManager.dispatch({ result: file, pointer: '#/components/schemas/Pet' })

    expect(fileManager.files[0]?.sources.map((source) => source.pointer)).toStrictEqual([
      '#/components/schemas/Pet',
      '#/components/schemas/Pet/properties/status',
    ])
    expect(file.sources[0]?.pointer).toBeUndefined()
  })

  it('merges the fragments of one file once, when the files are read, and leaves each fragment unchanged', () => {
    const fileManager = new FileManager()
    const fragments = ['a', 'b', 'c'].map((value) => makeFile('index.ts', value))
    const createFile = vi.spyOn(ast.factory, 'createFile')

    for (const fragment of fragments) fileManager.dispatch({ result: [fragment] })
    expect(createFile).not.toHaveBeenCalled()

    const [file] = fileManager.files
    expect(createFile).toHaveBeenCalledOnce()
    expect(file?.sources.map((source) => source.nodes?.map((node) => ('value' in node ? node.value : '')).join(''))).toStrictEqual(['a', 'b', 'c'])
    expect(fragments.map((fragment) => fragment.sources.length)).toStrictEqual([1, 1, 1])
    createFile.mockRestore()
  })

  it('drops an import used only by a duplicate source the file does not keep', () => {
    const fragment = (name: string, value: string, imports: Array<{ name: Array<string>; path: string }>) =>
      ast.factory.createFile({
        path: 'index.ts',
        baseName: 'index.ts',
        sources: [ast.factory.createSource({ name, nodes: [ast.factory.createText(value)] })],
        imports: imports.map((item) => ast.factory.createImport({ names: item.name.map((name) => ({ name })), path: item.path })),
        exports: [],
      })
    const fragments = [
      fragment('Pet', 'type Pet = A', [{ name: ['A'], path: './a.ts' }]),
      fragment('Pet', 'type Pet = B', [{ name: ['B'], path: './b.ts' }]),
      fragment('Order', 'type Order = string', []),
    ]
    const dispatched = new FileManager()
    const upserted = new FileManager()

    for (const item of fragments) {
      dispatched.dispatch({ result: [item] })
      upserted.upsert(item)
    }

    for (const manager of [dispatched, upserted]) {
      expect(manager.files[0]?.imports.map((item) => item.path)).toStrictEqual(['./a.ts'])
    }
  })
})
