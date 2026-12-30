import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ast } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import * as z from 'zod/mini'
import { Diagnostics } from './diagnostics.ts'
import { defineExtension } from './extension.ts'
import { Kubb } from './kubb.ts'
import { isLossy, type KubbEvent, type KubbEventPayloads, type SerializedEvent } from './kubbEvents.ts'
import { kubbEventSchema, type payloadSchemas } from './kubbEventSchema.ts'
import type { Adapter } from './adapter.ts'
import type { Config } from './types.ts'

const FIXTURES = path.join(import.meta.dirname, '../fixtures')
const roots: Array<string> = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const spec = 'openapi: 3.1.0\ncomponents:\n  schemas:\n    Pet: {}\n    Order: {}\n'

const adapter: Adapter = {
  ...createMockedAdapter({
    async parse() {
      const schemas = ['Pet', 'Order'].map((name) => ast.factory.createSchema({ name, type: 'string', pointer: `#/components/schemas/${name}` }))

      return { node: ast.factory.createInput({ schemas, meta: { title: 'Pet Store' } }), document: null }
    },
  }),
  locate(source, location) {
    const start = source.indexOf(('pointer' in location ? location.pointer : '').split('/').at(-1)!)

    return start === -1 ? undefined : { start, end: start + 3 }
  },
}

function makePlugin({ name, onSchema }: { name: string; onSchema?: (schema: string) => void }) {
  return defineExtension({
    kind: 'plugin',
    meta: { name },
    setup: () => ({
      visitor: {
        async visit(node, ctx) {
          if (node.kind !== 'Schema' || !node.name) return
          onSchema?.(node.name)
          const file = ast.factory.createFile({
            // Every node adds to one file: several files finish in an order that differs per run.
            path: path.join(ctx.root, 'models.ts'),
            baseName: 'models.ts',
            sources: [ast.factory.createSource({ nodes: [ast.factory.createText(`export const ${name}${node.name} = null`)] })],
          })
          await ctx.dispatch({ result: [file], pointer: node.pointer })
        },
      },
    }),
  })()
}

/**
 * The events of a real build as lines of JSON, with what differs between two runs replaced: ids, times, and the
 * folder of the project.
 */
async function record({ plugins, commands }: { plugins: Config['plugins']; commands: Array<string> }): Promise<string> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-events-')))
  roots.push(root)
  fs.writeFileSync(path.join(root, 'openapi.yaml'), spec)
  fs.writeFileSync(path.join(root, 'hello.mjs'), `console.log('one\\ntwo')\n`)
  fs.writeFileSync(path.join(root, 'fail.mjs'), `console.error('Cannot find the file')\nprocess.exitCode = 3\n`)
  const run = Kubb.generate([
    {
      name: 'petstore',
      root,
      input: './openapi.yaml',
      output: { path: './gen', format: false, lint: false, postGenerate: commands },
      adapter,
      plugins,
    },
  ])
  const reading = Array.fromAsync(run.events)
  await Array.fromAsync(run)
  const events = await reading
  const ids: Array<string> = []
  const toStable = (key: string, value: unknown): unknown => {
    if (key === 'timestamp' || key === 'duration') return 0
    if (key === 'kubbVersion') return '6.0.0'
    if (typeof value !== 'string') return value
    if (key === 'id' && !value.startsWith('plugin:')) {
      if (!ids.includes(value)) ids.push(value)
      return `id-${ids.indexOf(value)}`
    }

    return value.replaceAll(root, '/project').replaceAll('\\', '/')
  }

  return `${events.map((event) => JSON.stringify(event, toStable)).join('\n')}\n`
}

describe('payloadSchemas', () => {
  it('describes every payload type exactly', () => {
    expectTypeOf<{ [TType in keyof typeof payloadSchemas]: z.infer<(typeof payloadSchemas)[TType]> }>().toEqualTypeOf<KubbEventPayloads>()
  })
})

describe('schemas/kubb-event.json', () => {
  it('is generated from the event schema', async () => {
    // `input` leaves the objects open, so an event with a field of a later version still validates.
    const generated = z.toJSONSchema(kubbEventSchema, { target: 'draft-07', io: 'input' })

    await expect(`${JSON.stringify(generated, null, 2)}\n`).toMatchFileSnapshot('../schemas/kubb-event.json')
  })
})

describe('fixtures', () => {
  it('holds the events of a build that succeeds', async () => {
    const recorded = await record({ plugins: [makePlugin({ name: 'types' }), makePlugin({ name: 'zod' })], commands: ['node hello.mjs'] })

    await expect(recorded).toMatchFileSnapshot('../fixtures/run.ndjson')
  })

  it('holds the events of a build that fails', async () => {
    const warns = makePlugin({
      name: 'types',
      onSchema(name) {
        const location = { kind: 'schema', pointer: `#/components/schemas/${name}` } as const
        if (name === 'Pet') Diagnostics.report({ code: Diagnostics.code.deprecated, severity: 'warning', message: 'Pet is deprecated', location })
      },
    })
    const crashes = makePlugin({
      name: 'zod',
      onSchema() {
        throw new Error('Cannot print the schema')
      },
    })

    await expect(await record({ plugins: [warns, crashes], commands: [] })).toMatchFileSnapshot('../fixtures/failed-run.ndjson')
  })

  it('holds the events of a failed output command', async () => {
    const recorded = await record({ plugins: [makePlugin({ name: 'types' })], commands: ['node fail.mjs'] })

    await expect(recorded).toMatchFileSnapshot('../fixtures/failed-command.ndjson')
  })

  it.each(fs.readdirSync(FIXTURES))('%s holds only events the schema describes', (name) => {
    const events = fs
      .readFileSync(path.join(FIXTURES, name), 'utf8')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as KubbEvent)

    expect(events.length).toBeGreaterThan(0)
    // Parsing drops a field the schema does not have, so an equal event holds none.
    expect(events.map((event) => kubbEventSchema.parse(event))).toStrictEqual(events)
  })
})

describe('isLossy', () => {
  const lossy: Array<SerializedEvent> = [
    { type: 'kubb:step:progress', data: { step: 'files' } },
    { type: 'kubb:message', data: { level: 'info', message: 'info' } },
    { type: 'kubb:message', data: { level: 'success', message: 'success' } },
  ]
  const kept: Array<SerializedEvent> = [
    { type: 'kubb:message', data: { level: 'warn', message: 'warn' } },
    { type: 'kubb:message', data: { level: 'error', message: 'error' } },
    { type: 'kubb:action:output', data: { id: 'id', line: 'line' } },
    { type: 'kubb:result', data: { duration: 0, status: 'success' } },
  ]

  it('drops progress and messages that report no problem', () => {
    expect(lossy.map(isLossy)).toStrictEqual([true, true, true])
    expect(kept.map(isLossy)).toStrictEqual([false, false, false, false])
  })
})
