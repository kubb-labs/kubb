import { describe, expect, it } from 'vitest'
import { findDeprecatedEnv, resolveStudioRuntimeConfig } from './runtimeConfig.ts'

describe('resolveStudioRuntimeConfig', () => {
  it('defaults the config path to the bundled data/kubb.config.ts', () => {
    const config = resolveStudioRuntimeConfig({} as NodeJS.ProcessEnv, '/app/docker/runner')

    expect(config.configPath).toBe('data/kubb.config.ts')
    expect(config.resolvedConfigPath).toBe('/app/docker/runner/data/kubb.config.ts')
  })

  it('resolves an explicit relative KUBB_RUNNER_CONFIG against KUBB_RUNNER_ROOT', () => {
    const config = resolveStudioRuntimeConfig(
      { KUBB_RUNNER_ROOT: '/srv/project', KUBB_RUNNER_CONFIG: 'kubb.config.ts' } as NodeJS.ProcessEnv,
      '/app/docker/runner',
    )

    expect(config.resolvedConfigPath).toBe('/srv/project/kubb.config.ts')
  })

  // Writing generated output and editing the config someone maintains by hand are separate grants.
  it('does not let allowWrite imply allowConfigEdit', () => {
    const config = resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_WRITE: 'true' } as NodeJS.ProcessEnv)

    expect(config.allowConfigEdit).toBe(false)
  })

  // Installing a package runs the package manager, so it is a grant of its own.
  it('does not let allowConfigEdit imply allowAdd', () => {
    const config = resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_CONFIG_EDIT: 'true' } as NodeJS.ProcessEnv)

    expect(config.allowAdd).toBe(false)
  })

  it('keeps allowUpdate apart from allowAdd', () => {
    expect(resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_ADD: 'true' } as NodeJS.ProcessEnv).allowUpdate).toBe(false)
    expect(resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_UPDATE: 'true' } as NodeJS.ProcessEnv).allowUpdate).toBe(true)
  })

  it('keeps allowInputEdit off unless KUBB_RUNNER_ALLOW_INPUT_EDIT is true', () => {
    expect(resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_CONFIG_EDIT: 'true' } as NodeJS.ProcessEnv).allowInputEdit).toBe(false)
    expect(resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_INPUT_EDIT: 'true' } as NodeJS.ProcessEnv).allowInputEdit).toBe(true)
  })

  // Reading the parsed spec is its own grant, apart from reading the generated files.
  it('does not let allowRead imply allowReadInput', () => {
    const config = resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_READ: 'true' } as NodeJS.ProcessEnv)

    expect(config.allowRead).toBe(true)
    expect(config.allowReadInput).toBe(false)
    expect(resolveStudioRuntimeConfig({ KUBB_RUNNER_ALLOW_READ_INPUT: 'true' } as NodeJS.ProcessEnv).allowReadInput).toBe(true)
  })

  it('still grants the old variable names, with one deprecation message each', () => {
    const env = { KUBB_RUNNER_ALLOW_INSTALL: 'true', KUBB_RUNNER_ALLOW_SAVE_INPUT: 'true', KUBB_RUNNER_ALLOW_READ_AST: 'true' } as NodeJS.ProcessEnv
    const config = resolveStudioRuntimeConfig(env)

    expect([config.allowAdd, config.allowInputEdit, config.allowReadInput, config.allowConfigEdit]).toStrictEqual([true, true, true, false])
    expect(findDeprecatedEnv(env)).toStrictEqual([
      'KUBB_RUNNER_ALLOW_INSTALL is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_ADD instead.',
      'KUBB_RUNNER_ALLOW_SAVE_INPUT is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_INPUT_EDIT instead.',
      'KUBB_RUNNER_ALLOW_READ_AST is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_READ_INPUT instead.',
    ])
    expect(findDeprecatedEnv({ KUBB_RUNNER_ALLOW_ADD: 'true' } as NodeJS.ProcessEnv)).toStrictEqual([])
  })

  it.each(['', 'not-a-number', '0', '-5'])('uses client timing defaults and one replica for an unusable number (%s)', (value) => {
    const config = resolveStudioRuntimeConfig({
      KUBB_RUNNER_RETRY_TIMEOUT: value,
      KUBB_RUNNER_HEARTBEAT_INTERVAL: value,
      KUBB_RUNNER_MAX_CONCURRENT: value,
    } as NodeJS.ProcessEnv)

    expect(config.maxRetryDelay).toBeUndefined()
    expect(config.heartbeatInterval).toBeUndefined()
    expect(config.replicas).toBe(1)
  })
})
