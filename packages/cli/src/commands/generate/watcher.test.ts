import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startWatcher } from './watcher.ts'

describe('startWatcher', () => {
  let dir: string
  const stops: Array<() => Promise<void>> = []

  afterEach(async () => {
    await Promise.all(stops.splice(0).map((stop) => stop()))
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('debounces a burst of saves into one build and names the change', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    const file = join(dir, 'petstore.yaml')
    await writeFile(file, 'openapi: 3.1.0\n')
    const builds: Array<Array<string>> = []
    const messages: Array<string> = []

    stops.push(
      await startWatcher(
        [file],
        async (paths) => {
          builds.push(paths)
        },
        { info: (message) => messages.push(message), error: (message) => messages.push(message) },
      ),
    )
    // The watch starts asynchronously; give it a moment before the first write.
    await new Promise((resolve) => setTimeout(resolve, 50))

    await writeFile(file, 'openapi: 3.1.0\ninfo: {}\n')
    // An atomic save: write a temporary file and move it over the watched one.
    await writeFile(join(dir, 'petstore.yaml.tmp'), 'openapi: 3.1.0\ninfo: { title: pets }\n')
    await rename(join(dir, 'petstore.yaml.tmp'), file)

    await vi.waitFor(() => expect(builds).toHaveLength(1), { timeout: 2_000 })
    await new Promise((resolve) => setTimeout(resolve, 200))

    expect(builds).toStrictEqual([[file]])
    expect(messages.length).toBeGreaterThan(0)
    expect(messages.every((message) => stripVTControlCharacters(message).endsWith(`${relative(process.cwd(), file)} changed`))).toBe(true)
  })

  it('watches a folder at any depth and skips node_modules', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    await mkdir(join(dir, 'specs', 'pets'), { recursive: true })
    await mkdir(join(dir, 'node_modules', 'pkg'), { recursive: true })
    const builds: Array<Array<string>> = []
    const messages: Array<string> = []

    stops.push(
      await startWatcher(
        [dir],
        async (paths) => {
          builds.push(paths)
        },
        { info: (message) => messages.push(stripVTControlCharacters(message)), error: (message) => messages.push(message) },
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    await writeFile(join(dir, 'node_modules', 'pkg', 'index.js'), '')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(builds).toStrictEqual([])

    await writeFile(join(dir, 'specs', 'pets', 'petstore.yaml'), 'openapi: 3.1.0\n')
    await vi.waitFor(() => expect(builds).toStrictEqual([[dir]]), { timeout: 2_000 })
    expect(messages.every((message) => message.endsWith(`${relative(process.cwd(), join(dir, 'specs', 'pets', 'petstore.yaml'))} changed`))).toBe(true)
  })

  it('reports a removed file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    const file = join(dir, 'petstore.yaml')
    await writeFile(file, 'openapi: 3.1.0\n')
    const messages: Array<string> = []

    stops.push(await startWatcher([file], async () => {}, { info: (message) => messages.push(stripVTControlCharacters(message)), error: () => {} }))
    await new Promise((resolve) => setTimeout(resolve, 50))

    await rm(file)
    await vi.waitFor(() => expect(messages.at(-1)).toMatch(/petstore\.yaml removed$/), { timeout: 2_000 })
  })

  it('rebuilds when the file a symlinked input points at changes', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    await mkdir(join(dir, 'specs'))
    const target = join(dir, 'specs', 'petstore.yaml')
    const link = join(dir, 'openapi.yaml')
    await writeFile(target, 'openapi: 3.1.0\n')
    await symlink(target, link)
    const builds: Array<Array<string>> = []
    const messages: Array<string> = []

    stops.push(
      await startWatcher(
        [link],
        async (paths) => {
          builds.push(paths)
        },
        { info: (message) => messages.push(stripVTControlCharacters(message)), error: () => {} },
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    await writeFile(target, 'openapi: 3.1.0\ninfo: {}\n')

    await vi.waitFor(() => expect(builds).toStrictEqual([[link]]), { timeout: 2_000 })
    expect(messages.at(-1)).toMatch(/openapi\.yaml changed$/)
  })

  it('rebuilds when an input appears in a folder that did not exist at the start', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    const file = join(dir, 'specs', 'petstore.yaml')
    const builds: Array<Array<string>> = []

    stops.push(
      await startWatcher(
        [file],
        async (paths) => {
          builds.push(paths)
        },
        { info: () => {}, error: () => {} },
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    await mkdir(join(dir, 'specs'))
    await writeFile(file, 'openapi: 3.1.0\n')

    await vi.waitFor(() => expect(builds).toStrictEqual([[file]]), { timeout: 3_000 })
  })

  it('keeps rebuilding after the folder of an input is removed and created again', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    await mkdir(join(dir, 'specs'))
    const file = join(dir, 'specs', 'petstore.yaml')
    await writeFile(file, 'openapi: 3.1.0\n')
    const builds: Array<Array<string>> = []

    stops.push(
      await startWatcher(
        [file],
        async (paths) => {
          builds.push(paths)
        },
        { info: () => {}, error: () => {} },
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    await rm(join(dir, 'specs'), { recursive: true })
    await mkdir(join(dir, 'specs'))
    await writeFile(file, 'openapi: 3.1.0\n')
    await vi.waitFor(() => expect(builds.length).toBeGreaterThan(0), { timeout: 3_000 })
    // Past the poll, so the new folder is the one being watched.
    await new Promise((resolve) => setTimeout(resolve, 1_300))
    const before = builds.length

    await writeFile(file, 'openapi: 3.1.0\ninfo: {}\n')

    await vi.waitFor(() => expect(builds.length).toBeGreaterThan(before), { timeout: 3_000 })
  })

  it('follows a symlinked input that is pointed at another file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'kubb-watch-'))
    await mkdir(join(dir, 'v1'))
    await mkdir(join(dir, 'v2'))
    const next = join(dir, 'v2', 'petstore.yaml')
    const link = join(dir, 'openapi.yaml')
    await writeFile(join(dir, 'v1', 'petstore.yaml'), 'openapi: 3.0.0\n')
    await writeFile(next, 'openapi: 3.1.0\n')
    await symlink(join(dir, 'v1', 'petstore.yaml'), link)
    const builds: Array<Array<string>> = []

    stops.push(
      await startWatcher(
        [link],
        async (paths) => {
          builds.push(paths)
        },
        { info: () => {}, error: () => {} },
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 50))

    await rm(link)
    await symlink(next, link)
    await vi.waitFor(() => expect(builds).toHaveLength(1), { timeout: 3_000 })

    await writeFile(next, 'openapi: 3.1.0\ninfo: {}\n')

    await vi.waitFor(() => expect(builds).toHaveLength(2), { timeout: 3_000 })
  })
})
