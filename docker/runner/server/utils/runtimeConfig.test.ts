import { describe, expect, it } from 'vitest'
import { createRuntimeConfig } from './runtimeConfig.ts'

describe('createRuntimeConfig', () => {
  it('defaults the config path to the bundled data/kubb.config.ts', () => {
    const config = createRuntimeConfig({ env: {}, cwd: '/app/docker/runner' })

    expect(config.configPath).toBe('data/kubb.config.ts')
    expect(config.resolvedConfigPath).toBe('/app/docker/runner/data/kubb.config.ts')
  })

  it('resolves an explicit relative KUBB_RUNNER_CONFIG against KUBB_RUNNER_ROOT', () => {
    const config = createRuntimeConfig({
      env: { KUBB_RUNNER_ROOT: '/srv/project', KUBB_RUNNER_CONFIG: 'kubb.config.ts' },
      cwd: '/app/docker/runner',
    })

    expect(config.resolvedConfigPath).toBe('/srv/project/kubb.config.ts')
  })

  // Writing generated output and editing the config someone maintains by hand are separate grants.
  it('does not let allowWrite imply allowConfigEdit', () => {
    const config = createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_WRITE: 'true' } })

    expect(config.permissions.allowConfigEdit).toBe(false)
  })

  // Installing a package runs the package manager, so it is a grant of its own.
  it('does not let allowConfigEdit imply allowAdd', () => {
    const config = createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_CONFIG_EDIT: 'true' } })

    expect(config.permissions.allowAdd).toBe(false)
  })

  it('keeps allowUpdate apart from allowAdd', () => {
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_ADD: 'true' } }).permissions.allowUpdate).toBe(false)
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_UPDATE: 'true' } }).permissions.allowUpdate).toBe(true)
  })

  it('keeps allowInputEdit off unless KUBB_RUNNER_ALLOW_INPUT_EDIT is true', () => {
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_CONFIG_EDIT: 'true' } }).permissions.allowInputEdit).toBe(false)
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_INPUT_EDIT: 'true' } }).permissions.allowInputEdit).toBe(true)
  })

  // Reading the parsed spec is its own grant, apart from reading the generated files.
  it('does not let allowRead imply allowReadInput', () => {
    const config = createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_READ: 'true' } })

    expect(config.permissions.allowRead).toBe(true)
    expect(config.permissions.allowReadInput).toBe(false)
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_READ_INPUT: 'true' } }).permissions.allowReadInput).toBe(true)
  })

  it('still grants the old variable names, with one deprecation message each', () => {
    const env = { KUBB_RUNNER_ALLOW_INSTALL: 'true', KUBB_RUNNER_ALLOW_SAVE_INPUT: 'true', KUBB_RUNNER_ALLOW_READ_AST: 'true' }
    const config = createRuntimeConfig({ env })

    expect(config.permissions).toMatchObject({ allowAdd: true, allowInputEdit: true, allowReadInput: true, allowConfigEdit: false })
    expect(config.deprecations).toStrictEqual([
      'KUBB_RUNNER_ALLOW_INSTALL is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_ADD instead.',
      'KUBB_RUNNER_ALLOW_SAVE_INPUT is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_INPUT_EDIT instead.',
      'KUBB_RUNNER_ALLOW_READ_AST is deprecated and will be removed in a future version. Use KUBB_RUNNER_ALLOW_READ_INPUT instead.',
    ])
    expect(createRuntimeConfig({ env: { KUBB_RUNNER_ALLOW_ADD: 'true' } }).deprecations).toStrictEqual([])
  })

  it.each(['', 'not-a-number', '0', '-5'])('uses client timing defaults and one replica for an unusable number (%s)', (value) => {
    const config = createRuntimeConfig({
      env: { KUBB_RUNNER_RETRY_TIMEOUT: value, KUBB_RUNNER_HEARTBEAT_INTERVAL: value, KUBB_RUNNER_MAX_CONCURRENT: value },
    })

    expect(config.maxRetryDelay).toBeUndefined()
    expect(config.heartbeatInterval).toBeUndefined()
    expect(config.replicas).toBe(1)
  })
})
