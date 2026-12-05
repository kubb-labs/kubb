import process from 'node:process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('runValidate', () => {
  let cwd: string
  beforeEach(async () => {
    vi.resetModules()
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    cwd = await mkdtemp(join(tmpdir(), 'kubb-validate-'))
    vi.spyOn(process, 'cwd').mockReturnValue(cwd)
  })

  afterEach(async () => {
    vi.doUnmock('@kubb/adapter-oas')
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    await rm(cwd, { recursive: true, force: true })
  })

  // The `cli` summary a person at an interactive terminal gets. Outside one, such as here, `cli` prints plain text.
  async function richOutput() {
    const env = await import('../../utils/env.ts')

    return vi.spyOn(env, 'isRichOutput').mockReturnValue(true)
  }

  it('validates input when @kubb/adapter-oas is available', async () => {
    const validate = vi.fn(async () => undefined)
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => ({ name: 'oas', validate }),
    }))
    using logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using fetchSpy = vi.spyOn(globalThis, 'fetch')
    using _rich = await richOutput()

    const { run: runValidate } = await import('./run.ts')

    await runValidate({ input: 'spec.yaml' })

    expect(validate).toHaveBeenCalledWith('spec.yaml', { throwOnError: true })
    const summary = stripVTControlCharacters(logSpy.mock.calls.flat().join('\n'))
    expect(summary).toContain('✓ Validation passed')
    expect(summary).toContain('1 specification validated')
    expect(summary).toContain('Input    spec.yaml')
    expect(summary).toContain('Adapter  oas')
    expect(summary).not.toContain('Plugins')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('prints install guidance when @kubb/adapter-oas is missing', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => {
        throw new Error("Cannot find module '@kubb/adapter-oas'")
      },
    }))
    using errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    using exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    using _rich = await richOutput()

    const { run: runValidate } = await import('./run.ts')

    await runValidate({ input: 'spec.yaml' })

    const summary = stripVTControlCharacters(errorSpy.mock.calls.flat().join('\n'))
    expect(summary).toContain('✗ Could not validate')
    expect(summary).toContain('@kubb/adapter-oas · not installed')
    expect(summary).toContain('Install it with:')
    expect(summary).toContain('npm install @kubb/adapter-oas')
    expect(summary).toContain("Cannot find module '@kubb/adapter-oas'")
    expect(exitSpy).not.toHaveBeenCalled()
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })

  it('validates with the configured adapter instead of OpenAPI', async () => {
    const marker = join(cwd, 'validated.txt')
    await writeFile(
      join(cwd, 'kubb.config.mjs'),
      `
      import { writeFileSync } from 'node:fs'
      export default {
        root: ${JSON.stringify(cwd)},
        adapter: {
          name: 'graphql', document: null, options: {},
          parse() { throw new Error('Generation must not run') },
          async validate(input, options) {
            if (!options.throwOnError) throw new Error('Validation must throw on errors')
            writeFileSync(${JSON.stringify(marker)}, input)
          },
        },
      }
    `,
    )
    vi.doMock('@kubb/adapter-oas', () => {
      throw new Error('OpenAPI adapter must not load')
    })
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using _rich = await richOutput()
    const { run } = await import('./run.ts')
    await run({ input: 'schema.graphql' })
    expect(await readFile(marker, 'utf8')).toBe(join(cwd, 'schema.graphql'))
    expect(stripVTControlCharacters(log.mock.calls.flat().join('\n'))).toContain('Adapter  graphql')
  })

  it('passes a harness to the adapter when the config sets security', async () => {
    const marker = join(cwd, 'harness.txt')
    await writeFile(
      join(cwd, 'kubb.config.mjs'),
      `
      import { writeFileSync } from 'node:fs'
      export default {
        root: ${JSON.stringify(cwd)},
        security: { net: { deny: ['example.com'] } },
        adapter: {
          name: 'graphql', document: null, options: {},
          async validate(input, options) {
            writeFileSync(${JSON.stringify(marker)}, String(options.harness?.allows('https://example.com/x')))
          },
        },
      }
    `,
    )
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')
    await run({ input: 'schema.graphql' })
    expect(await readFile(marker, 'utf8')).toBe('false')
  })

  it('does not substitute OpenAPI when a config has no adapter', async () => {
    await writeFile(join(cwd, 'kubb.config.mjs'), `export default { root: ${JSON.stringify(cwd)} }`)
    using error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    using _rich = await richOutput()
    const { run } = await import('./run.ts')
    await run({ input: 'schema.graphql' })
    expect(error.mock.calls.flat().join('\n')).toContain('No adapter is configured')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })

  const failingAdapter = () => ({
    adapterOas: () => ({
      name: 'oas',
      validate: async () => {
        throw new Error('API definition schema validation failed.')
      },
    }),
  })

  // Runs `kubb validate --reporter json` and parses the object it writes to stdout.
  type ValidateJson = Record<string, unknown> & { diagnostics: Array<Record<string, unknown>> }

  async function runJson(): Promise<ValidateJson> {
    const writes: Array<string> = []
    using _write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk))
      return true
    })
    const { run } = await import('./run.ts')
    await run({ input: 'spec.yaml', reporter: 'json' })
    return JSON.parse(writes.join('')) as ValidateJson
  }

  it('prints a failed validation as one json object', async () => {
    vi.doMock('@kubb/adapter-oas', failingAdapter)

    const result = await runJson()

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(result).toMatchObject({ status: 'failed', input: 'spec.yaml', adapters: ['oas'] })
    expect(result.diagnostics[0]).toMatchObject({ severity: 'error', message: 'API definition schema validation failed.' })
  })

  it('prints a passed validation as one json object without diagnostics', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))

    const result = await runJson()

    expect(process.exitCode).toBeUndefined()
    expect(result).toMatchObject({ status: 'success', input: 'spec.yaml', adapters: ['oas'], diagnostics: [] })
  })

  it('prints only the json object outside an interactive terminal', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    const result = await runJson()

    expect(result).toMatchObject({ status: 'success', diagnostics: [] })
    expect(log).not.toHaveBeenCalled()
  })

  it('gives the install command as the fix in json when @kubb/adapter-oas is missing', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => {
        throw new Error("Cannot find module '@kubb/adapter-oas'")
      },
    }))

    const result = await runJson()

    process.exitCode = undefined
    expect(result).toMatchObject({ status: 'failed', adapters: ['@kubb/adapter-oas'] })
    expect(result.diagnostics[0]?.help).toBe('Install it with `npm install @kubb/adapter-oas`.')
  })

  it('prints a failed validation with its code and next step as plain text outside an interactive terminal', async () => {
    vi.doMock('@kubb/adapter-oas', failingAdapter)
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')

    await run({ input: 'spec.yaml' })

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    const text = log.mock.calls.flat().join('\n')
    expect(text).toMatch(/^✗ kubb validate failed · spec\.yaml · oas · /)
    expect(text).toContain('error KUBB_UNKNOWN: API definition schema validation failed.')
    expect(text).toContain('next: fix the spec, then run `kubb validate` again')
  })

  it('prints one success line outside an interactive terminal', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')

    await run({ input: 'spec.yaml' })

    expect(log.mock.calls).toHaveLength(1)
    expect(String(log.mock.calls[0]?.[0])).toMatch(/^✓ kubb validate · spec\.yaml · oas · /)
  })
})
