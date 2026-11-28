import { ast, type SchemaNode } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import { describe, expect, it, vi } from 'vitest'

const checkout = vi.hoisted(() => ({ path: '/tmp/kubb-git/spec.yaml', dispose: vi.fn(async () => {}) }))
vi.mock('./gitInput.ts', async (importOriginal) => ({ ...(await importOriginal<object>()), checkoutGitInput: vi.fn(async () => checkout) }))

import { detectSharedSchemas } from './detectSharedSchemas.ts'
import { type Diagnostic, Diagnostics } from './diagnostics.ts'
import { Hookable } from './hookable.ts'
import { memoryStorage } from './storages/memoryStorage.ts'
import type { Config, KubbHooks } from './types.ts'

const ref = (name: string) => ast.factory.createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
const object = (name: string, properties: Record<string, SchemaNode>) =>
  ast.factory.createSchema({
    type: 'object',
    name,
    properties: Object.entries(properties).map(([key, schema]) => ast.factory.createProperty({ name: key, schema })),
  })
const string = () => ast.factory.createSchema({ type: 'string' })

function makeConfig(schemas: Array<SchemaNode>, shared: Config['shared'] = { path: './gen/common' }): Config {
  return {
    root: '/project',
    input: './spec.json',
    output: { path: './gen/api' },
    shared,
    parsers: [],
    reporters: [],
    adapter: createMockedAdapter({ parse: vi.fn(async () => ast.factory.createInput({ schemas })) }),
    plugins: [],
    storage: memoryStorage(),
  }
}

// Collects the `kubb:warn` messages detection reports.
async function detect(configs: Array<Config>) {
  const hooks = new Hookable<KubbHooks>()
  const warnings: Array<string> = []
  hooks.hook('kubb:warn', ({ message }) => void warnings.push(message))
  const result = await detectSharedSchemas({ configs, hooks })
  return { schemas: result.map((entry) => entry?.names), warnings, result }
}

describe('detectSharedSchemas', () => {
  it('limits the specs it parses to the `fileRefs` folders and the `fetch` of the run', async () => {
    const configs = [makeConfig([]), makeConfig([])]
    const fetch = vi.fn<typeof globalThis.fetch>()

    await detectSharedSchemas({ configs, hooks: new Hookable<KubbHooks>(), fileRefs: ['/project'], fetch })

    for (const config of configs)
      expect(config.adapter!.parse).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fileRefs: ['/project'], fetch }))
  })

  it('shares a schema that only some configs define, and lists on each config only the shared schemas it defines', async () => {
    const name = () => ast.factory.createSchema({ type: 'string', name: 'Name' })
    const address = () => object('Address', { street: string() })
    const pets = makeConfig([name(), address(), object('Pet', { name: ref('Name') })])
    const shop = makeConfig([address(), object('Order', { address: ref('Address') })])
    const components = makeConfig([name()])

    const { schemas } = await detect([pets, shop, components])

    expect(schemas).toStrictEqual([['Name', 'Address'], ['Address'], ['Name']])
  })

  it('shares a schema with the configs that define it the same, and the schemas that reference it, when another defines it differently', async () => {
    const badge = () => object('Badge', { tag: ref('Tag') })
    const pets = makeConfig([object('Tag', { label: string() }), badge()])
    const shop = makeConfig([object('Tag', { label: string() }), badge()])
    const components = makeConfig([object('Tag', { text: string() }), badge()])

    const { schemas, warnings } = await detect([pets, shop, components])

    expect(schemas).toStrictEqual([['Tag', 'Badge'], ['Tag', 'Badge'], []])
    expect(warnings).toStrictEqual(['The specs define these schemas differently: Tag.'])
  })

  it('keeps a schema defined differently, and every shared candidate that references it, in each output', async () => {
    const swatch = () => object('Swatch', { color: ref('Color') })
    const animals = makeConfig([object('Color', { hex: string() }), swatch()])
    const fruits = makeConfig([object('Color', { rgb: string() }), swatch()])

    const { schemas, warnings } = await detect([animals, fruits])

    expect(schemas).toStrictEqual([[], []])
    expect(warnings).toStrictEqual(['The specs define these schemas differently: Color.'])
  })

  it('parses a git input from its checkout, and deletes the checkout afterwards', async () => {
    const animals = { ...makeConfig([string()]), input: 'git+https://github.com/org/api.git#main:spec.yaml' }
    const fruits = makeConfig([string()])

    await detect([animals, fruits])

    expect(animals.adapter!.parse).toHaveBeenCalledWith({ type: 'path', path: checkout.path }, expect.anything())
    expect(checkout.dispose).toHaveBeenCalledOnce()
  })

  it('shares nothing, without parsing, when fewer than two configs set shared', async () => {
    const unshared = { ...makeConfig([string()]), shared: undefined }
    const alone = makeConfig([string()])

    const { schemas } = await detect([unshared, alone])

    expect(schemas).toStrictEqual([undefined, []])
    for (const config of [unshared, alone]) expect(config.adapter!.parse).not.toHaveBeenCalled()
  })

  it('shares nothing when a spec fails to parse, and leaves the error to the build', async () => {
    const animals = makeConfig([ast.factory.createSchema({ type: 'string', name: 'Name' })])
    const fruits = makeConfig([ast.factory.createSchema({ type: 'string', name: 'Name' })])
    vi.mocked(fruits.adapter!.parse).mockRejectedValue(new Error('broken'))

    const { schemas } = await detect([animals, fruits])

    expect(schemas).toStrictEqual([[], []])
  })

  it('compares the configs of each shared path on their own', async () => {
    const tag = (field: string) => object('Tag', { [field]: string() })
    const a = makeConfig([tag('label')])
    const b = makeConfig([tag('label')])
    const c = makeConfig([tag('text')], { path: './gen/other' })
    const d = makeConfig([tag('text')], { path: './gen/other' })
    const e = makeConfig([tag('text')], { path: './gen/other' })

    const { schemas } = await detect([a, b, c, d, e])

    expect(schemas).toStrictEqual([['Tag'], ['Tag'], ['Tag'], ['Tag'], ['Tag']])
  })

  it('gives the configs of one shared directory the same record of written files, and another directory its own', async () => {
    const { result } = await detect([makeConfig([string()]), makeConfig([string()]), makeConfig([string()], { path: './gen/other' })])
    const [first, second, other] = result.map((entry) => entry!.written)

    expect(second).toBe(first)
    expect(other).not.toBe(first)
  })

  it('marks the first config of a shared directory to clean it when any config that uses it sets output.clean', async () => {
    const animals = makeConfig([string()])
    const fruits = { ...makeConfig([string()]), output: { path: './gen/fruits', clean: true } }
    const alone = { ...makeConfig([string()], { path: './gen/other' }), output: { path: './gen/alone', clean: true } }

    const { result } = await detect([animals, fruits, alone])

    expect(result.map((entry) => entry?.clean)).toStrictEqual([true, false, true])
  })

  it('shares nothing when a spec reports an error while it parses, and hands each parsed spec to its build', async () => {
    const missing: Diagnostic = { code: Diagnostics.code.refNotFound, severity: 'error', message: 'Could not find a definition for #/components/schemas/Tag.' }
    const pets = makeConfig([object('Tag', { label: string() })])
    const shop = makeConfig([object('Tag', { label: string() })])
    shop.adapter!.parse = vi.fn(async () => {
      // Like the OAS adapter: report into the active build, or throw outside one.
      if (!Diagnostics.report(missing)) throw new Diagnostics.Error(missing)
      return ast.factory.createInput({ schemas: [object('Tag', { label: string() })] })
    })

    const { schemas, result } = await detect([pets, shop])
    const reported: Array<Diagnostic> = []
    result[1]!.parsed!.attach((diagnostic) => reported.push(diagnostic))

    expect(schemas).toStrictEqual([[], []])
    expect(result.map((entry) => entry?.parsed?.input.schemas.map((schema) => schema.name))).toStrictEqual([['Tag'], ['Tag']])
    expect(reported).toStrictEqual([missing])
  })

  it('hands over each parse when configs share one adapter instance', async () => {
    const pets = makeConfig([object('Tag', { label: string() })])
    const shop = { ...makeConfig([]), adapter: pets.adapter }

    const { result } = await detect([pets, shop])

    expect(result.map((entry) => entry?.parsed?.input.kind)).toStrictEqual(['Input', 'Input'])
  })

  it('drops a long chain of schemas whose last link is defined differently', async () => {
    const size = 2000
    const chain = (last: () => SchemaNode) => Array.from({ length: size }, (_, i) => object(`S${i}`, { next: i + 1 < size ? ref(`S${i + 1}`) : last() }))

    const { schemas, warnings } = await detect([makeConfig(chain(string)), makeConfig(chain(() => ast.factory.createSchema({ type: 'number' })))])

    expect(schemas).toStrictEqual([[], []])
    expect(warnings).toStrictEqual([`The specs define these schemas differently: S${size - 1}.`])
  })

  it('keeps the schemas whose refs every sharing spec also shares, on random specs', async () => {
    let seed = 11
    const random = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return Math.floor((seed / 2 ** 31) * max)
    }

    for (let round = 0; round < 40; round++) {
      const names = Array.from({ length: 2 + random(6) }, (_, i) => `N${i}`)
      const refsOf = new Map(names.map((name) => [name, names.filter(() => random(3) === 0)]))
      const specs = Array.from({ length: 2 + random(3) }, () =>
        names.filter(() => random(4) !== 0).map((name) => ({ name, variant: random(4) === 0 ? 'number' : 'string' })),
      )
      const configs = specs.map((spec) =>
        makeConfig(
          spec.map(({ name, variant }) =>
            object(name, {
              value: ast.factory.createSchema({ type: variant as 'string' }),
              ...Object.fromEntries(refsOf.get(name)!.map((target) => [target, ref(target)])),
            }),
          ),
        ),
      )

      // The fixed point, computed one full pass at a time.
      let sharedBy = new Map<string, Set<number>>()
      for (const name of names) {
        const byVariant = new Map<string, Set<number>>()
        specs.forEach((spec, index) => {
          const entry = spec.find((schema) => schema.name === name)
          if (entry) byVariant.set(entry.variant, (byVariant.get(entry.variant) ?? new Set()).add(index))
        })
        const largest = [...byVariant.values()].reduce<Set<number>>((best, next) => (next.size > best.size ? next : best), new Set())
        if (largest.size >= 2) sharedBy.set(name, largest)
      }
      for (let changed = true; changed;) {
        changed = false
        const next = new Map<string, Set<number>>()
        for (const [name, indexes] of sharedBy) {
          const keep = new Set([...indexes].filter((index) => refsOf.get(name)!.every((target) => sharedBy.get(target)?.has(index))))
          changed ||= keep.size !== indexes.size
          if (keep.size >= 2) next.set(name, keep)
        }
        sharedBy = next
      }
      const expected = specs.map((_, index) => [...sharedBy].flatMap(([name, indexes]) => (indexes.has(index) ? [name] : [])).sort())

      const { schemas } = await detect(configs)

      expect(schemas.map((names) => [...names!].sort())).toStrictEqual(expected)
    }
  })
})
