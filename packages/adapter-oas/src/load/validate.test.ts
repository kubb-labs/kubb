import { describe, expect, it, vi } from 'vitest'
import { type Diagnostic, Diagnostics } from '@kubb/kit'
import type { Document } from '../types.ts'
import { validateDocument, validateDocumentInWorker } from './validate.ts'

// Records each result a validation worker posts, so a test can tell the worker from the in-place fallback.
const workerSpy = vi.hoisted(() => vi.fn())

vi.mock('node:worker_threads', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:worker_threads')>()
  return {
    ...actual,
    Worker: function (...args: ConstructorParameters<typeof actual.Worker>) {
      const worker = new actual.Worker(...args)
      worker.once('message', workerSpy)
      return worker
    },
  }
})

describe('validateDocument', () => {
  const invalidSchema: Document = {
    openapi: '3.0.3',
    info: { title: 'Invalid API', version: '1.0.0' },
    paths: {
      '/pets': {
        get: {
          responses: {
            '200': {},
          },
        },
      },
    },
  } as unknown as Document

  it('throws when throwOnError is enabled, listing the same problems it warns about, without colors', async () => {
    const warnings: Array<Diagnostic> = []
    await Diagnostics.scope(
      (diagnostic) => warnings.push(diagnostic),
      () => validateDocument(invalidSchema),
    )
    const error = Diagnostics.from(await validateDocument(invalidSchema, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error).toMatchObject({ code: Diagnostics.code.invalidSpec, severity: 'error' })
    expect(error.message).not.toContain('\u001b[')
    for (const warning of warnings) expect(error.message).toContain(warning.message)
  })

  it('throws KUBB_INVALID_SPEC with throwOnError when the validator itself fails', async () => {
    const document = { ...invalidSchema, paths: {}, components: { schemas: { A: { $ref: './missing-validate-target.yaml' } } } } as unknown as Document
    const error = await validateDocument(document, { throwOnError: true }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidSpec, message: expect.stringContaining('missing-validate-target.yaml') })
  })

  it('points the thrown error at the first problem in the spec', async () => {
    const error = Diagnostics.from(await validateDocument(invalidSchema, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error.location).toStrictEqual({ kind: 'document', pointer: '#/paths/~1pets/get/responses/200' })
  })

  it('points a missing $ref at the reference', async () => {
    const document = {
      openapi: '3.0.3',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { type: 'array', items: { $ref: '#/components/schemas/Missing' } } } },
    } as unknown as Document
    const error = Diagnostics.from(await validateDocument(document, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error.location).toStrictEqual({ kind: 'schema', pointer: '#/components/schemas/Missing', ref: '#/components/schemas/Missing' })
  })

  it('gives each warning the pointer of its problem', async () => {
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(invalidSchema),
    )

    expect(diagnostics.filter(Diagnostics.isProblem).map((diagnostic) => diagnostic.location)).toContainEqual({
      kind: 'document',
      pointer: '#/paths/~1pets/get/responses/200',
    })
  })

  it('reports each problem as a KUBB_INVALID_SPEC warning inside a build', async () => {
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(invalidSchema),
    )

    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics.every((diagnostic) => diagnostic.code === Diagnostics.code.invalidSpec && diagnostic.severity === 'warning')).toBe(true)
    expect(diagnostics.every((diagnostic) => !Diagnostics.isProblem(diagnostic) || !diagnostic.message.includes('\n'))).toBe(true)
  })

  it('validates an OpenAPI 3.2 document', async () => {
    const valid = {
      openapi: '3.2.0',
      info: { title: 'Streams', version: '1.0.0' },
      paths: { '/pets': { query: { responses: { '200': { description: 'ok' } } } } },
    }
    const invalid = { openapi: '3.2.0', info: { title: 'Streams', version: '1.0.0' }, paths: { '/pets': { get: { responses: 'none' } } } }
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(valid as unknown as Document),
    )

    expect(diagnostics).toStrictEqual([])
    await expect(validateDocument(invalid as unknown as Document, { throwOnError: true })).rejects.toThrow()
  })

  it('reports nothing for a valid document', async () => {
    const diagnostics: Array<Diagnostic> = []
    const validSchema = { openapi: '3.0.3', info: { title: 'Valid API', version: '1.0.0' }, paths: {} } as unknown as Document

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(validSchema),
    )

    expect(diagnostics).toStrictEqual([])
  })
})

describe('validateDocumentInWorker', () => {
  const invalidSchema = {
    openapi: '3.0.3',
    info: { title: 'Invalid API', version: '1.0.0' },
    paths: { '/pets': { get: { responses: { '200': {} } } } },
  } as unknown as Document

  it('reports the same warnings as validateDocument', async () => {
    const inPlace: Array<Diagnostic> = []
    const inWorker: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => inPlace.push(diagnostic),
      () => validateDocument(invalidSchema),
    )
    await Diagnostics.scope(
      (diagnostic) => inWorker.push(diagnostic),
      () => validateDocumentInWorker(invalidSchema),
    )

    expect(workerSpy).toHaveBeenCalled()
    expect(inWorker.length).toBeGreaterThan(0)
    expect(inWorker).toStrictEqual(inPlace)
  })

  it('validates a large document in the worker, within its memory limits', async () => {
    const schemas = Object.fromEntries(
      Array.from({ length: 4000 }, (_, index) => [
        `Schema${index}`,
        {
          type: 'object',
          properties: { id: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, root: { $ref: '#/components/schemas/Schema0' } },
        },
      ]),
    )
    const largeSchema = { openapi: '3.0.3', info: { title: 'Large API', version: '1.0.0' }, paths: {}, components: { schemas } } as unknown as Document
    workerSpy.mockClear()

    await validateDocumentInWorker(largeSchema)

    expect(workerSpy).toHaveBeenCalledWith({ valid: true })
  })

  it('reports nothing for a valid document', async () => {
    const diagnostics: Array<Diagnostic> = []
    const validSchema = { openapi: '3.0.3', info: { title: 'Valid API', version: '1.0.0' }, paths: {} } as unknown as Document

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocumentInWorker(validSchema),
    )

    expect(diagnostics).toStrictEqual([])
  })
})
