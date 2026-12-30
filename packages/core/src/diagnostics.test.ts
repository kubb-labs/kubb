import type { AsyncLocalStorage } from 'node:async_hooks'
import { readFile } from 'node:fs/promises'
import { stripVTControlCharacters } from 'node:util'
import { createDiagnosticError } from '@internals/utils'
import { describe, expect, it } from 'vitest'
import { type Diagnostic, Diagnostics, type ProblemDiagnostic } from './diagnostics.ts'
import type { DiagnosticFormatOptions } from './formatDiagnostic.ts'
import type { KubbEvent } from './kubbEvents.ts'
import { createRun, getEventSource } from './run.ts'

declare global {
  namespace Kubb {
    interface DiagnosticRegistry {
      coreTest: 'KUBB_CORE_TEST'
    }
  }
}

const problem = (over: Partial<ProblemDiagnostic> = {}): ProblemDiagnostic => ({ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'boom', ...over })

describe('Diagnostics.docsUrl', () => {
  it('slugifies the code into a kubb.dev docs link', () => {
    expect(Diagnostics.docsUrl('KUBB_REF_NOT_FOUND')).toMatch(/^https:\/\/kubb\.dev\/docs\/\d+\.x\/reference\/diagnostics#kubb-ref-not-found$/)
  })
})

describe('Diagnostics.explain', () => {
  it.each(Object.values(Diagnostics.code))('documents %s with a title, cause and fix', (code) => {
    const text = expect.stringMatching(/./)

    expect(Diagnostics.explain(code)).toStrictEqual({ title: text, cause: text, fix: text })
  })

  it('has a section for every code on the diagnostics docs page', async () => {
    const page = await readFile(new URL('../../../docs/6.x/reference/diagnostics.md', import.meta.url), 'utf8')
    const missing = Object.values(Diagnostics.code).filter((code) => !page.includes(`### ${code} {#`))

    expect(missing).toEqual([])
  })
})

describe('Diagnostics.register', () => {
  it('explains the code of another package once it is registered, and prints it without a reason before', () => {
    const diagnostic = problem({ code: 'KUBB_CORE_TEST' })
    const docs = `  docs: ${Diagnostics.docsUrl('KUBB_CORE_TEST')}`

    expect(Diagnostics.format(diagnostic)).toStrictEqual(['error KUBB_CORE_TEST: boom', docs])

    Diagnostics.register({ coreTest: { code: 'KUBB_CORE_TEST', title: 'Test', cause: 'A test threw it.', fix: 'Ignore it.' } })

    expect(Diagnostics.code.coreTest).toBe('KUBB_CORE_TEST')
    expect(Diagnostics.format(diagnostic)).toStrictEqual(['error KUBB_CORE_TEST: boom', '  why: A test threw it.', '  fix: Ignore it.', docs])
    expect(Diagnostics.serialize(diagnostic)).toMatchObject({ title: 'Test', cause: 'A test threw it.', help: 'Ignore it.' })
  })
})

describe('Diagnostics.serialize', () => {
  it('keeps the JSON-safe fields, adds the catalog entry and a docsUrl, and turns the cause into messages', () => {
    const serialized = Diagnostics.serialize(
      problem({ help: 'fix it', plugin: '@kubb/plugin-zod', location: { kind: 'schema', pointer: '#/components/schemas/Pet' }, cause: new Error('root') }),
    )

    expect(serialized).toStrictEqual({
      code: 'KUBB_REF_NOT_FOUND',
      severity: 'error',
      message: 'boom',
      title: Diagnostics.explain('KUBB_REF_NOT_FOUND')?.title,
      cause: Diagnostics.explain('KUBB_REF_NOT_FOUND')?.cause,
      help: 'fix it',
      plugin: '@kubb/plugin-zod',
      location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
      causes: ['root'],
      docsUrl: Diagnostics.docsUrl('KUBB_REF_NOT_FOUND'),
    })
  })

  it('leaves the credentials out of a URL that a cause or its stack quotes', () => {
    const cause = new TypeError('Cannot fetch https://user:hunter2@example.test/openapi.yaml')
    const crash = problem({ code: 'KUBB_ADAPTER_FAILED', cause })

    expect(Diagnostics.serialize(crash).causes).toStrictEqual(['TypeError: Cannot fetch https://example.test/openapi.yaml'])
    expect(JSON.stringify(Diagnostics.serialize(crash))).not.toContain('hunter2')
    expect(Diagnostics.format(crash, { verbose: true }).join('\n')).not.toContain('hunter2')
  })

  it('falls back to the catalog fix when the diagnostic has no help, except for info', () => {
    expect(Diagnostics.serialize(problem()).help).toBe(Diagnostics.explain('KUBB_REF_NOT_FOUND')?.fix)
    expect(Diagnostics.serialize(problem({ code: 'KUBB_PLUGIN_INFO', severity: 'info' })).help).toBeUndefined()
  })

  it('lists the cause chain without the messages already in `message`, and adds the root stack for a crash', () => {
    const root = new TypeError('x is undefined')
    const wrapped = new Error('Config failed loading', { cause: root })

    const crash = Diagnostics.serialize(problem({ code: 'KUBB_PLUGIN_FAILED', message: 'Config failed loading', cause: wrapped }))
    expect(crash.causes).toStrictEqual(['TypeError: x is undefined'])
    expect(crash.stack).toBe(root.stack)

    expect(Diagnostics.serialize(problem({ cause: wrapped })).stack).toBeUndefined()
  })

  it('omits the docsUrl for the unknown fallback code', () => {
    expect(Diagnostics.serialize(problem({ code: 'KUBB_UNKNOWN' })).docsUrl).toBeUndefined()
  })
})

describe('Diagnostics.from', () => {
  it('keeps the code of an error built with createDiagnosticError, as a package without a runtime core import throws it', () => {
    const diagnostic = Diagnostics.from(
      createDiagnosticError({ code: 'KUBB_MODULE_NOT_FOUND', message: 'Install typescript', help: 'Run npm install typescript' }),
    )

    expect(diagnostic).toMatchObject({ code: 'KUBB_MODULE_NOT_FOUND', severity: 'error', message: 'Install typescript', help: 'Run npm install typescript' })
  })

  it('recognizes a DiagnosticError from a duplicated core copy structurally', () => {
    // A different `@kubb/core` copy produces a DiagnosticError that fails `instanceof` but
    // still carries its `diagnostic`. Simulate one with a plain Error of the same shape.
    const foreign = Object.assign(new Error('missing'), {
      name: 'DiagnosticError',
      diagnostic: { code: 'KUBB_INPUT_NOT_FOUND', severity: 'error', message: 'missing' },
    })

    expect(Diagnostics.from(foreign).code).toBe('KUBB_INPUT_NOT_FOUND')
  })

  it.each([
    ['a plain error', new Error('boom'), 'boom'],
    ['a non-error thrown value', 'oops', 'oops'],
  ])('returns KUBB_UNKNOWN for %s', (_name, thrown, message) => {
    expect(Diagnostics.from(thrown)).toMatchObject({ code: 'KUBB_UNKNOWN', severity: 'error', message })
  })

  it('should surface the root cause message, not the wrapper, for a wrapped unknown error', () => {
    const root = new Error('plugin blew up')
    const wrapped = new Error('Error in async listener for "kubb:plugins:start"', { cause: root })

    const diagnostic = Diagnostics.from(wrapped)
    expect(diagnostic).toMatchObject({ code: 'KUBB_UNKNOWN', message: 'plugin blew up' })
    expect(diagnostic.cause).toBe(root)
  })

  it('returns the innermost coded error, where the problem started', () => {
    const inner = new Diagnostics.Error({ code: 'KUBB_INVALID_PLUGIN_OPTIONS', severity: 'error', message: 'inner' })
    const outer = new Diagnostics.Error({ code: 'KUBB_UNKNOWN', severity: 'error', message: 'Config failed loading', cause: inner })

    expect(Diagnostics.from(outer)).toMatchObject({ code: 'KUBB_INVALID_PLUGIN_OPTIONS', message: 'inner' })
  })

  it('points a crash thrown without a cause at itself, so its stack survives', () => {
    const error = new Diagnostics.Error({ code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'invariant broken' })

    expect(Diagnostics.serialize(Diagnostics.from(error)).stack).toBe(error.stack)
    expect(Diagnostics.from(new Diagnostics.Error({ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'x' })).cause).toBeUndefined()
  })

  it('should not loop on a self-referencing cause', () => {
    const error = new Error('boom') as Error & { cause: unknown }
    error.cause = error

    expect(Diagnostics.from(error).code).toBe('KUBB_UNKNOWN')
  })
})

describe('Diagnostics.fromExtension', () => {
  const extension = { meta: { name: 'plugin-acme', issues: 'https://github.com/acme/plugin/issues' } }

  it('adds the issue tracker to a *_FAILED code the extension throws itself', () => {
    const error = new Diagnostics.Error({ code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: 'invariant broken' })

    expect(Diagnostics.fromExtension(error, { kind: 'plugin', extension })).toMatchObject({
      code: 'KUBB_PLUGIN_FAILED',
      message: 'invariant broken',
      plugin: 'plugin-acme',
      issues: 'https://github.com/acme/plugin/issues',
    })
  })

  it('names an adapter in the message, not in `plugin`, so it is not counted as a failed plugin', () => {
    const adapter = Diagnostics.fromExtension(new Error('boom'), { kind: 'adapter', extension: { meta: { name: 'oas' } } })

    expect(adapter).toMatchObject({ code: 'KUBB_ADAPTER_FAILED', message: 'adapter "oas" crashed: boom' })
    expect(adapter).not.toHaveProperty('plugin')
    expect(adapter).not.toHaveProperty('issues')
  })

  it('keeps the code of a structured error and adds no issue link', () => {
    const error = new Diagnostics.Error({ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing' })

    expect(Diagnostics.fromExtension(error, { kind: 'plugin', extension })).toStrictEqual({ ...error.diagnostic, plugin: 'plugin-acme' })
  })

  it('does not treat an abort as a crash', () => {
    const abort = new DOMException('aborted', 'AbortError')

    expect(Diagnostics.fromExtension(abort, { kind: 'adapter', extension })).toMatchObject({ code: 'KUBB_UNKNOWN' })
  })
})

describe('Diagnostics.count', () => {
  it('counts problems by severity and ignores performance', () => {
    const counts = Diagnostics.count([
      problem(),
      problem({ severity: 'warning' }),
      problem({ severity: 'info' }),
      Diagnostics.performance({ plugin: 'a', duration: 5 }),
    ])

    expect(counts).toStrictEqual({ errors: 1, warnings: 1, infos: 1 })
  })
})

// styleText respects NO_COLOR/non-TTY, so assert on the plain text the parts contain.
describe('Diagnostics.format', () => {
  /** An error with a fixed stack, so the snapshots do not depend on where the test runs. */
  const withStack = (error: Error, frames: Array<string>) =>
    Object.assign(error, { stack: [`${error.name}: ${error.message}`, ...frames.map((frame) => `    at ${frame}`)].join('\n') })

  const cases: Array<[string, Diagnostic]> = [
    [
      'a coded problem with location and help',
      {
        code: 'KUBB_REF_NOT_FOUND',
        severity: 'error',
        message: 'Could not find #/components/schemas/Owner',
        plugin: 'plugin-ts',
        location: { kind: 'schema', pointer: '#/components/schemas/Pet/properties/owner' },
        help: 'Add the missing definition under components.schemas, or fix the $ref.',
      },
    ],
    [
      'a plugin crash with a cause chain',
      {
        code: 'KUBB_PLUGIN_FAILED',
        severity: 'error',
        message: 'While generating operation "listPets" (GET /pets): Cannot read name',
        plugin: 'plugin-zod',
        location: { kind: 'operation', pointer: '#/paths/~1pets/get' },
        issues: 'https://github.com/acme/plugin-zod/issues',
        cause: new Error('Cannot read name', { cause: withStack(new TypeError('node.schema is undefined'), ['print (zod.ts:12:3)', 'run (zod.ts:40:9)']) }),
      },
    ],
    ['an unknown error', { code: 'KUBB_UNKNOWN', severity: 'error', message: 'boom', cause: withStack(new Error('boom'), ['config (kubb.config.ts:3:9)']) }],
    [
      'a warning',
      {
        code: 'KUBB_UNSUPPORTED_FORMAT',
        severity: 'warning',
        message: 'Format "money" falls back to string',
        plugin: 'plugin-ts',
        location: { kind: 'schema', pointer: '#/components/schemas/Order/properties/total' },
      },
    ],
  ]

  const render = (diagnostic: Diagnostic, options: DiagnosticFormatOptions) => stripVTControlCharacters(Diagnostics.format(diagnostic, options).join('\n'))
  // The docs link follows the package major, so the snapshots leave the version out.
  const maskMajor = (text: string) => text.replaceAll(/docs\/\d+\.x/g, 'docs/<major>.x')

  it.each(cases)('renders %s for an agent', (_label, diagnostic) => {
    expect(maskMajor(render(diagnostic, { audience: 'agent' }))).toMatchSnapshot()
  })

  it.each(cases)('renders %s for a human', (_label, diagnostic) => {
    expect(maskMajor(render(diagnostic, { audience: 'human', width: 80 }))).toMatchSnapshot()
  })

  it('shows the full stack to a human only when verbose', () => {
    const [, crash] = cases[1]!

    expect(render(crash, { audience: 'human', width: 80 })).not.toContain('at run (zod.ts:40:9)')
    expect(render(crash, { audience: 'human', width: 80, verbose: true })).toContain('at run (zod.ts:40:9)')
  })

  it('keeps the code on the first line of a multi-line message for both audiences', () => {
    const multiLine: Diagnostic = { code: 'KUBB_INVALID_DOCUMENT', severity: 'error', message: 'Cannot parse at line 7, column 1:\n\n  /pets: [unclosed\n^' }

    expect(render(multiLine, { audience: 'agent' }).split('\n').slice(0, 3)).toStrictEqual([
      'error KUBB_INVALID_DOCUMENT: Cannot parse at line 7, column 1:',
      '    /pets: [unclosed',
      '  ^',
    ])
    expect(render(multiLine, { audience: 'human', width: 80 }).split('\n')[0]).toMatch(/^✖ Cannot parse at line 7, column 1: +KUBB_INVALID_DOCUMENT$/)
  })

  it('replaces the pointer with the resolved file position, and draws the frame only for a human', () => {
    const [, coded] = cases[0]!
    const position = { file: 'petStore.yaml', line: 117, column: 15, frame: ['116 │   owner:', "117 │     $ref: '#/components/schemas/Owner'"] }

    expect(render(coded, { audience: 'agent', position }).split('\n')[1]).toBe('  at: petStore.yaml:117:15 (#/components/schemas/Pet/properties/owner)')
    expect(render(coded, { audience: 'human', width: 80, position }).split('\n').slice(1, 4)).toStrictEqual([
      '  at   petStore.yaml:117:15',
      '    116 │   owner:',
      "    117 │     $ref: '#/components/schemas/Owner'",
    ])
  })

  it('keeps an agent block free of escape codes even when color is on', () => {
    const [, coded] = cases[0]!

    expect(Diagnostics.format(coded).join('\n')).toBe(render(coded, { audience: 'agent' }))
  })
})

describe('Diagnostics.dedupe', () => {
  it('drops problems sharing code + pointer + plugin, keeps every performance record', () => {
    const loc = { kind: 'schema', pointer: '#/components/schemas/Pet' } as const
    const result = Diagnostics.dedupe([
      problem({ location: loc, plugin: 'a' }),
      problem({ location: loc, plugin: 'a' }),
      problem({ location: loc, plugin: 'b' }),
      Diagnostics.performance({ plugin: 'a', duration: 1 }),
      Diagnostics.performance({ plugin: 'a', duration: 2 }),
    ])

    // one per (a) and (b), plus both performance records
    expect(result).toHaveLength(4)
  })

  it('keeps distinct location-less problems from one plugin, and drops an exact repeat', () => {
    const result = Diagnostics.dedupe([
      problem({ plugin: 'a', message: 'first warning' }),
      problem({ plugin: 'a', message: 'second warning' }),
      problem({ plugin: 'a', message: 'first warning' }),
    ])

    expect(result.map((diagnostic) => diagnostic.message)).toStrictEqual(['first warning', 'second warning'])
  })

  it('treats the empty root pointer as a location, so messages there still collapse', () => {
    const loc = { kind: 'schema', pointer: '' } as const
    const result = Diagnostics.dedupe([problem({ location: loc, plugin: 'a', message: 'one' }), problem({ location: loc, plugin: 'a', message: 'two' })])

    expect(result).toHaveLength(1)
  })
})

describe('Diagnostics.scope / Diagnostics.report', () => {
  it('routes reported diagnostics to the active sink and returns true', () => {
    const collected: Array<Diagnostic> = []
    const reported = Diagnostics.scope(
      (diagnostic) => collected.push(diagnostic),
      () => Diagnostics.report(problem()),
    )

    expect(reported).toBe(true)
    expect(collected).toHaveLength(1)
  })

  it('shares the sink with another copy of @kubb/core through globalThis', () => {
    const sink = (globalThis as Record<symbol, AsyncLocalStorage<(diagnostic: Diagnostic) => void>>)[Symbol.for('kubb.diagnostics.reporter')]
    const collected: Array<Diagnostic> = []

    sink!.run(
      (diagnostic) => collected.push(diagnostic),
      () => Diagnostics.report(problem()),
    )

    expect(collected).toHaveLength(1)
  })

  it('returns false when there is no active run', () => {
    expect(Diagnostics.report(problem())).toBe(false)
  })
})

describe('Diagnostics.emit', () => {
  async function emitted(...values: Array<unknown>): Promise<Array<KubbEvent>> {
    const run = createRun()
    for (const value of values) Diagnostics.emit(run, value)
    run.close()

    return Array.fromAsync(run.events)
  }

  it('sends a diagnostic as it is, with no docs page for an unknown one', async () => {
    const unknown = { code: 'KUBB_UNKNOWN', severity: 'error', message: 'Config failed loading: kubb.config.ts', help: 'Fix it.' } as const
    const diagnostic = { ...unknown, cause: new Error('boom') }

    const [event] = await emitted(diagnostic)

    expect(event).toMatchObject({ type: 'kubb:diagnostic' })
    expect(event?.data).toStrictEqual(unknown)
    expect(event?.type === 'kubb:diagnostic' && getEventSource(event)).toBe(diagnostic)
  })

  it('finds the code of a thrown value in its cause', async () => {
    const coded = new Error('outer', { cause: new Diagnostics.Error({ code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'x' }) })

    const [event] = await emitted(coded)

    expect(event).toMatchObject({ type: 'kubb:diagnostic', data: { code: 'KUBB_REF_NOT_FOUND', message: 'x' } })
  })

  it.each([
    ['its own message, not the one of its cause', new Error('Config failed loading', { cause: new Error('boom') }), { message: 'Config failed loading' }],
    ['the name of a special error', new TypeError('x is not a function'), { message: 'TypeError: x is not a function' }],
    [
      'the help it carries',
      new Diagnostics.Error({ code: 'KUBB_UNKNOWN', severity: 'error', message: 'Config failed loading', help: 'Fix it.' }),
      { message: 'Config failed loading', help: 'Fix it.' },
    ],
    ['the text of a value that is no error', 'boom', { message: 'boom' }],
  ])('gives a thrown value without a code KUBB_UNKNOWN and %s', async (_label, thrown, data) => {
    const [event] = await emitted(thrown)

    expect(event?.data).toStrictEqual({ code: 'KUBB_UNKNOWN', severity: 'error', ...data })
    expect(event?.type === 'kubb:diagnostic' && getEventSource(event)).toMatchObject({ cause: thrown instanceof Error ? thrown : expect.any(Error) })
  })
})
