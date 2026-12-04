import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from './index.ts'

describe('run', () => {
  let stderr: Array<string>

  beforeEach(() => {
    stderr = []
    vi.spyOn(console, 'error').mockImplementation((...args: Array<unknown>) => {
      stderr.push(args.join(' '))
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.exitCode = undefined
  })

  it('ends an unknown flag with exit code 1 and no stack trace', async () => {
    await expect(run(['--nope'])).resolves.toBeUndefined()

    expect(process.exitCode).toBe(1)
    expect(stderr.join('\n')).toContain('Run the command with --help to see its arguments.')
    expect(stderr.join('\n')).not.toContain('AggregateError')
  })
})
