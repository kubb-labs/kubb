import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
    const terminal = await import('@kubb/core/internal/terminal')

    return vi.spyOn(terminal, 'isRichOutput').mockReturnValue(true)
  }

  it('validates input when @kubb/adapter-oas is available', async () => {
    const validate = vi.fn(async () => undefined)
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => ({ name: 'oas', meta: { name: 'oas' }, validate }),
    }))
    using logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using fetchSpy = vi.spyOn(globalThis, 'fetch')
    using _rich = await richOutput()

    const { run: runValidate } = await import('./run-validate.ts')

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

  it('refuses a $ref of a git input that leaves its repository', async () => {
    const repo = join(cwd, 'repo')
    await mkdir(repo)
    await writeFile(join(cwd, 'outside.yaml'), 'type: object')
    const outside = JSON.stringify(join(cwd, 'outside.yaml'))
    await writeFile(
      join(repo, 'openapi.yaml'),
      `openapi: 3.1.0\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\ncomponents: { schemas: { Pet: { $ref: ${outside} } } }\n`,
    )
    const git = (...args: Array<string>) => execFileSync('git', ['-c', 'user.name=kubb', '-c', 'user.email=kubb@example.com', ...args], { cwd: repo })
    git('init', '--quiet', '--initial-branch', 'main')
    git('add', '.')
    git('commit', '--quiet', '-m', 'spec')
    using errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    using logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    const { run: runValidate } = await import('./run-validate.ts')

    await runValidate({ input: `git+${pathToFileURL(repo).href}#main:openapi.yaml` })

    expect([...errorSpy.mock.calls, ...logSpy.mock.calls].flat().join('\n')).toContain('KUBB_ACCESS_REFUSED')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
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

    const { run: runValidate } = await import('./run-validate.ts')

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
          name: 'graphql', meta: { name: 'graphql' }, options: {},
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
    const { run } = await import('./run-validate.ts')
    await run({ input: 'schema.graphql' })
    expect(await readFile(marker, 'utf8')).toBe(join(cwd, 'schema.graphql'))
    expect(stripVTControlCharacters(log.mock.calls.flat().join('\n'))).toContain('Adapter  graphql')
  })

  it('does not substitute OpenAPI when a config has no adapter', async () => {
    await writeFile(join(cwd, 'kubb.config.mjs'), `export default { root: ${JSON.stringify(cwd)} }`)
    using error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    using _rich = await richOutput()
    const { run } = await import('./run-validate.ts')
    await run({ input: 'schema.graphql' })
    expect(error.mock.calls.flat().join('\n')).toContain('No adapter is configured')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })

  const failingAdapter = () => ({
    adapterOas: () => ({
      name: 'oas',
      meta: { name: 'oas' },
      validate: async () => {
        throw new Error('API definition schema validation failed.')
      },
    }),
  })

  it('prints a failed validation with its code and next step as plain text outside an interactive terminal', async () => {
    vi.doMock('@kubb/adapter-oas', failingAdapter)
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'spec.yaml' })

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    const text = log.mock.calls.flat().join('\n')
    expect(text).toMatch(/^✗ kubb validate failed · spec\.yaml · oas · /)
    expect(text).toContain('error KUBB_ADAPTER_FAILED: adapter "oas" crashed: API definition schema validation failed.')
    expect(text).toContain('next: fix the spec, then run `kubb validate` again')
  })

  it.each([
    { reason: 'the config does not load', config: "throw new Error('broken')", next: 'fix the config' },
    { reason: 'the config has no adapter', config: 'export default {}', next: 'fix the config' },
    { reason: '@kubb/adapter-oas is missing', config: undefined, next: 'install `@kubb/adapter-oas`' },
  ])('names the next step when $reason', async ({ config, next }) => {
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => {
        throw new Error("Cannot find module '@kubb/adapter-oas'")
      },
    }))
    const configPath = config && join(cwd, 'kubb.config.mjs')
    if (configPath) await writeFile(configPath, config)
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'spec.yaml', configPath })

    process.exitCode = undefined
    expect(log.mock.calls.flat().join('\n')).toContain(`next: ${next}, then run \`kubb validate\` again`)
  })

  it('sends the failure as a diagnostic with the telemetry event', async () => {
    vi.doMock('@kubb/adapter-oas', failingAdapter)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const report = vi.fn(async () => {})
    const terminal = await import('@kubb/core/internal/terminal')
    using _track = vi.spyOn(terminal, 'trackRun').mockReturnValue(report)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'spec.yaml' })

    process.exitCode = undefined
    expect(report).toHaveBeenCalledWith({ status: 'failed', diagnostics: [expect.objectContaining({ code: 'KUBB_ADAPTER_FAILED', severity: 'error' })] })
  })

  it('prints one success line outside an interactive terminal', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'spec.yaml' })

    expect(log.mock.calls).toHaveLength(1)
    expect(String(log.mock.calls[0]?.[0])).toMatch(/^✓ kubb validate · spec\.yaml · oas · /)
  })

  it('returns the result and prints nothing with json', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    expect(await run({ input: 'spec.yaml', json: true })).toStrictEqual({ status: 'success', input: 'spec.yaml', adapters: ['oas'], diagnostics: [] })
    expect(log).not.toHaveBeenCalled()
  })

  it('returns a failed validation with its diagnostic and next step with json', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({
      adapterOas: () => ({
        name: 'oas',
        meta: { name: 'oas' },
        validate: async () => {
          throw new Error('boom')
        },
      }),
    }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    const result = await run({ input: 'spec.yaml', json: true })

    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(result).toMatchObject({
      status: 'failed',
      adapters: ['oas'],
      diagnostics: [{ code: 'KUBB_ADAPTER_FAILED', severity: 'error' }],
      next: 'fix the spec, then run `kubb validate` again',
    })
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('leaves the token of a URL input out of what it prints', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    using log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'https://example.com/openapi.yaml?token=secret' })

    const printed = log.mock.calls.flat().join('\n')
    expect(printed).toContain('https://example.com/openapi.yaml')
    expect(printed).not.toContain('secret')
  })

  it.each([
    ['KUBB_CONFIG_FAILED', "throw new Error('broken https://user:secret@example.com/config?token=abc')"],
    [
      'KUBB_INVALID_PLUGIN_OPTIONS',
      "throw Object.assign(new Error(), { name: 'DiagnosticError', diagnostic: { code: 'KUBB_INVALID_PLUGIN_OPTIONS', severity: 'error', message: 'broken https://user:secret@example.com/config?token=abc' } })",
    ],
  ])('warns with %s when it skips a config that does not load', async (code, config) => {
    const validate = vi.fn(async () => undefined)
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', meta: { name: 'oas' }, validate }) }))
    await writeFile(join(cwd, 'kubb.config.mjs'), config)
    using _log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    await run({ input: 'spec.yaml' })

    const text = warn.mock.calls.flat().join('\n')
    expect(text).toContain(`warning ${code}`)
    expect(text).toContain('broken https://example.com/config. Validating')
    expect(text).toContain("without the config's adapter")
    expect(validate).toHaveBeenCalledOnce()
  })

  it('names every adapter that read the spec in a failed result', async () => {
    const adapter = (name: string, fails: boolean) =>
      `{ name: '${name}', meta: { name: '${name}' }, validate: async () => { ${fails ? "throw new Error('boom')" : ''} } }`
    await writeFile(
      join(cwd, 'kubb.config.mjs'),
      `export default [{ input: 'a.yaml', adapter: ${adapter('first', false)} }, { input: 'a.yaml', adapter: ${adapter('second', true)} }]`,
    )
    const { run } = await import('./run-validate.ts')

    const result = await run({ input: 'spec.yaml', json: true })

    process.exitCode = undefined
    expect(result).toMatchObject({ status: 'failed', adapters: ['first', 'second'] })
  })

  it('returns the warning for a skipped config in the result with json, and prints none', async () => {
    vi.doMock('@kubb/adapter-oas', () => ({ adapterOas: () => ({ name: 'oas', validate: async () => undefined }) }))
    await writeFile(join(cwd, 'kubb.config.mjs'), "throw new Error('broken')")
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { run } = await import('./run-validate.ts')

    const result = await run({ input: 'spec.yaml', json: true })

    expect(result).toMatchObject({ status: 'success', diagnostics: [{ code: 'KUBB_CONFIG_FAILED', severity: 'warning' }] })
    expect(warn).not.toHaveBeenCalled()
  })
})
