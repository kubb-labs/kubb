import { describe, expect, test } from 'vitest'
import { stripTypes } from './strip-types.ts'

async function load(source: string): Promise<Record<string, unknown>> {
  return import(`data:text/javascript,${encodeURIComponent(stripTypes(source, 'test.ts'))}`)
}

describe('stripTypes', () => {
  test('removes types, interfaces and type-only syntax', () => {
    const code = stripTypes(
      'export type Pet = { id: number }\nexport interface Tag { name: string }\nexport const pet = { id: 1 } as const satisfies Pet\n',
      'pet.ts',
    )

    expect(code).toBe('export const pet = { id: 1 };')
  })

  test('removes type-only imports and exports and keeps the others', () => {
    const code = stripTypes(
      [
        "import { a, type B } from './a'",
        "import type C from './c'",
        "import { type D } from './d'",
        "import e, { type F } from './e'",
        "import './side'",
        'export { a, type B }',
        'export type { C }',
        "export type * from './types'",
        "export * from './values'",
      ].join('\n'),
      'modules.ts',
    )

    expect(code).toBe(["import { a } from './a';", "import e from './e';", "import './side';", 'export { a };', "export * from './values';"].join('\n'))
  })

  test('removes the type-only members and modifiers of a class', () => {
    const code = stripTypes(
      [
        'abstract class Client<T> extends Base<T> implements Api {',
        '  declare kind: string',
        "  private readonly url?: string = '/'",
        '  token!: string',
        '  abstract send(): void',
        '  get(id: number): Promise<T>',
        '  get(id?: number): Promise<T> { return this.request<T>(id!) }',
        '  [key: string]: unknown',
        '}',
      ].join('\n'),
      'client.ts',
    )

    expect(code).toBe(['class Client extends Base {', "  url = '/';", '  token;', '  get(id) {', '    return this.request(id);', '  }', '}'].join('\n'))
  })

  test('removes overloads, declarations and the type syntax of a function', () => {
    const code = stripTypes(
      [
        'export function find(id: string): Pet',
        'export function find<T>(this: Client, id?: T, @inject() ...rest: Array<string>): Pet { return (<Pet>rest[0]) satisfies Pet }',
        'declare function later(): void',
        'export declare const version: string',
        'namespace Gone { export const a = 1 }',
        'const list = new Map<string, number>()',
        'let late!: number',
      ].join('\n'),
      'find.ts',
    )

    expect(code).toBe(['export function find(id, ...rest) {', '  return (rest[0]);', '}', 'const list = new Map();', 'let late;'].join('\n'))
  })

  test('compiles enums to the same objects as tsc', async () => {
    const mod = await load(
      "export enum Status { Active = 'active', Archived = 'archived' }\nexport const enum Level { Low = -1, Mid, High = 10, Top }\nenum Local { A }\nexport const local = Local.A\n",
    )

    expect(mod.Status).toEqual({ Active: 'active', Archived: 'archived' })
    expect(mod.Level).toEqual({ Low: -1, '-1': 'Low', Mid: 0, 0: 'Mid', High: 10, 10: 'High', Top: 11, 11: 'Top' })
    expect(mod.local).toBe(0)
  })

  test('keeps quoted member names', async () => {
    const mod = await load("export enum Color { '#fff' = 'white', 'x-y' = 1 }\n")

    expect(mod.Color).toEqual({ '#fff': 'white', 'x-y': 1, 1: 'x-y' })
  })

  test('throws on invalid source', () => {
    expect(() => stripTypes('export const = 1', 'broken.ts')).toThrow(/broken\.ts/)
  })
})
