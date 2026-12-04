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

  it('validates input when @kubb/adapter-oas is available', async () => {
    const validate = vi.fn(async () => undefined)
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => ({ name: 'oas', validate }),
    }))
    using logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using fetchSpy = vi.spyOn(globalThis, 'fetch')

    const { run: runValidate } = await import('./run.ts')

    await runValidate({ input: 'spec.yaml' })

    expect(validate).toHaveBeenCalledWith('spec.yaml', expect.objectContaining({ throwOnError: true }))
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

  it('warns before falling back to OpenAPI when a found config does not load', async () => {
    await writeFile(join(cwd, 'kubb.config.mjs'), `throw new Error('Broken config')`)
    const validate = vi.fn(async () => undefined)
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')

    await run({ input: 'spec.yaml' })

    const printed = stripVTControlCharacters(log.mock.calls.flat().join('\n'))
    expect(printed).toContain('Could not load kubb.config.mjs.')
    expect(printed).toContain('Broken config')
    expect(printed).toContain('without the adapter and security rules of the config')
    expect(printed).toContain('✓ Validation passed')
    expect(validate).toHaveBeenCalled()
  })

  it('prints a failure with its diagnostic code', async () => {
    await writeFile(join(cwd, 'kubb.config.mjs'), `export default { root: ${JSON.stringify(cwd)} }`)
    using error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')

    await run({ input: 'schema.graphql' })

    expect(stripVTControlCharacters(error.mock.calls.flat().join('\n'))).toMatch(/^error KUBB_\w+: No adapter is configured/m)
    process.exitCode = undefined
  })

  it('warns on a read from the built-in deny list when the config sets no security', async () => {
    await writeFile(join(cwd, '.env'), 'TOKEN=secret')
    await writeFile(
      join(cwd, 'kubb.config.mjs'),
      `
      export default {
        root: ${JSON.stringify(cwd)},
        adapter: {
          name: 'graphql', document: null, options: {},
          async validate(_input, options) {
            await options.harness.read('.env')
          },
        },
      }
    `,
    )
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')

    await run({ input: 'schema.graphql' })

    const printed = stripVTControlCharacters(log.mock.calls.flat().join('\n'))
    expect(printed).toMatch(/warning KUBB_\w+: Read the local file .*\.env/)
    expect(printed).toContain('✓ Validation passed')
  })

  it('does not substitute OpenAPI when a config has no adapter', async () => {
    await writeFile(join(cwd, 'kubb.config.mjs'), `export default { root: ${JSON.stringify(cwd)} }`)
    using error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { run } = await import('./run.ts')
    await run({ input: 'schema.graphql' })
    expect(error.mock.calls.flat().join('\n')).toContain('No adapter is configured')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })
})
