import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canUseTTY, isRichOutput, reserveStdout } from './env.ts'

const originalIsTTY = process.stdout.isTTY
const originalColumns = process.stdout.columns

afterEach(() => {
  vi.unstubAllEnvs()
  Object.defineProperty(process.stdout, 'isTTY', {
    value: originalIsTTY,
    writable: true,
    configurable: true,
  })
  Object.defineProperty(process.stdout, 'columns', {
    value: originalColumns,
    writable: true,
    configurable: true,
  })
})

describe('canUseTTY', () => {
  beforeEach(() => {
    vi.stubEnv('CI', '')
    vi.stubEnv('GITHUB_ACTIONS', '')
  })

  it.each([
    { isTTY: false, columns: 80, ci: '', expected: false, label: 'no isTTY' },
    {
      isTTY: true,
      columns: 80,
      ci: 'true',
      expected: false,
      label: 'isTTY but in CI',
    },
    {
      isTTY: true,
      columns: 0,
      ci: '',
      expected: false,
      label: 'isTTY but columns is 0 (broken IDE terminal)',
    },
  ])('returns $expected when $label', ({ isTTY, columns, ci, expected }) => {
    Object.defineProperty(process.stdout, 'isTTY', {
      value: isTTY,
      writable: true,
      configurable: true,
    })
    Object.defineProperty(process.stdout, 'columns', {
      value: columns,
      writable: true,
      configurable: true,
    })
    vi.stubEnv('CI', ci)
    expect(canUseTTY()).toBe(expected)
  })
})

describe('reserveStdout', () => {
  it('prints to stdout and sends what the console logs to stderr', () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})
    using stdout = reserveStdout()

    stdout.print('event')
    console.log('from a plugin')
    console.info('from the config')
    console.dir({ from: 'a plugin' })

    expect(log.mock.calls).toStrictEqual([['event']])
    expect(error.mock.calls).toStrictEqual([['from a plugin'], ['from the config'], ["{ from: 'a plugin' }"]])
  })

  it('gives the console back once it is disposed', () => {
    const { log, dir } = console
    const stdout = reserveStdout()

    stdout[Symbol.dispose]()

    expect(console).toMatchObject({ log, dir })
  })

  it('turns off rich output', () => {
    Object.defineProperty(process.stdout, 'isTTY', { value: true, writable: true, configurable: true })
    Object.defineProperty(process.stdout, 'columns', { value: 80, writable: true, configurable: true })
    vi.stubEnv('CI', '')
    vi.stubEnv('GITHUB_ACTIONS', '')
    using _stdout = reserveStdout()

    expect(isRichOutput()).toBe(false)
  })

  it('lets the run finish when the reader closed the pipe', () => {
    using _stdout = reserveStdout()

    expect(() => process.stdout.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))).not.toThrow()
    expect(() => process.stdout.emit('error', new Error('disk full'))).toThrow('disk full')
  })
})
