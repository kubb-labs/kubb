import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { OperationNode, SchemaNode } from '@kubb/ast'
import { Hookable, type KubbHooks } from '@kubb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBuildTracker, diffBuilds, startWatcher } from './utils.ts'

describe('startWatcher', () => {
  let dir: string
  const stops: Array<() => Promise<void>> = []

  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop()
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
})

describe('createBuildTracker and diffBuilds', () => {
  const ctx = {} as KubbHooks['kubb:generate:schema'][1]

  async function build(hooks: Hookable<KubbHooks>, { schemas, operations }: { schemas: Array<string>; operations: Array<string> }) {
    for (const name of schemas) await hooks.callHook('kubb:generate:schema', { name } as SchemaNode, ctx)
    for (const operationId of operations) await hooks.callHook('kubb:generate:operation', { operationId } as OperationNode, ctx)
  }

  it('reports the schema and operation names added and removed since the last build', async () => {
    const hooks = new Hookable<KubbHooks>()
    const tracker = createBuildTracker(hooks)

    await build(hooks, { schemas: ['Pet', 'Order'], operations: ['getPet'] })
    const previous = tracker.take()
    await build(hooks, { schemas: ['Pet', 'Pet', 'Tag'], operations: ['getPet', 'addPet', 'deletePet'] })

    expect(diffBuilds(previous, tracker.take())).toStrictEqual({
      schemas: { added: 1, removed: 1 },
      operations: { added: 2, removed: 0 },
    })
  })
})
