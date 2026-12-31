import { ast } from '@kubb/ast'
import type { Config, Plugin } from '@kubb/core'
import { defineExtension, defineTemplate } from '@kubb/kit'
import { createMockedAdapter } from '@kubb/core/testing'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generate } from './generate.ts'

describe('generate', () => {
  // Records where the build places each schema file.
  function makeConfig({ root, name, placed }: { root: string; name: string; placed: Array<string> }): Config {
    const types = defineExtension({
      kind: 'plugin',
      meta: { name: 'types' },
      setup: ({ output }: { output: { path: string } }) => ({
        options: { output },
        templates: [
          defineTemplate({
            kind: 'Schema',
            render(node, ctx) {
              placed.push(
                ctx.getResolver('types').file({ name: node.name!, extname: '.ts', root: ctx.root, output: { path: 'types', mode: 'directory' } }).path,
              )
              return null
            },
          }),
        ],
      }),
    })({ output: { path: 'types' } }) as unknown as Plugin
    const schemas = [ast.factory.createSchema({ type: 'string', name: 'Name' }), ast.factory.createSchema({ type: 'string', name })]

    return {
      root,
      input: './spec.json',
      output: { path: `./gen/${name}`, clean: true },
      shared: { path: './gen/common' },
      adapter: createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ schemas }), document: null }) }),
      plugins: [types],
    }
  }

  it('places a schema the other entries of the config file define too under shared.path, and keeps what they wrote there', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-shared-path-'))
    try {
      const placed: Array<string> = []
      const kept = path.join(root, 'gen/common/types/fruit.ts')
      await mkdir(path.dirname(kept), { recursive: true })
      await writeFile(kept, 'kept')

      await generate({ configs: [makeConfig({ root, name: 'Animal', placed }), makeConfig({ root, name: 'Fruit', placed: [] })], allowExec: false })

      expect(placed).toStrictEqual([path.join(root, 'gen/common/types/name.ts'), path.join(root, 'gen/Animal/types/animal.ts')])
      expect(await readFile(kept, 'utf8')).toBe('kept')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('generate code index input positions', () => {
  it('places pointers in an input file inside the project, but not in one behind a symlink that leads outside it', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-index-input-'))
    const outside = await mkdtemp(path.join(tmpdir(), 'kubb-index-outside-'))
    try {
      await writeFile(path.join(root, 'spec.yaml'), 'openapi: 3.1.0\n')
      await writeFile(path.join(outside, 'spec.yaml'), 'secret: true\n')
      await symlink(outside, path.join(root, 'linked'), 'dir')
      const operations = [ast.factory.createOperation({ operationId: 'getPet', method: 'GET', path: '/pet', pointer: '#/paths/~1pet/get' })]
      const pet = defineExtension({ kind: 'plugin', meta: { name: 'pet' } })()
      const config = (input: string): Config => ({
        root,
        input,
        output: { path: './gen' },
        adapter: Object.assign(createMockedAdapter({ parse: async () => ({ node: ast.factory.createInput({ operations }), document: null }) }), {
          locate: () => ({ start: 0, end: 1 }),
        }),
        plugins: [pet],
      })

      const inside = await generate({ configs: [config('./spec.yaml')], allowExec: false, codeIndex: true })
      const linked = await generate({ configs: [config('./linked/spec.yaml')], allowExec: false, codeIndex: true })

      expect(inside.codeIndex?.inputPositions?.path).toBe('spec.yaml')
      expect(linked.codeIndex?.inputPositions).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})
