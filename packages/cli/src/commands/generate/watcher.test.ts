import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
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
})
