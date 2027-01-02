import v8 from 'node:v8'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withSmallYoungHeap } from './young-heap.ts'

describe('withSmallYoungHeap', () => {
  const setFlags = vi.spyOn(v8, 'setFlagsFromString')

  beforeEach(() => {
    vi.stubEnv('NODE_OPTIONS', '')
    setFlags.mockReset()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('keeps the young heap small only while the task runs', async () => {
    const result = await withSmallYoungHeap(async () => {
      expect(setFlags.mock.calls).toStrictEqual([['--semi-space-growth-factor=1']])
      return 'done'
    })

    expect(result).toBe('done')
    expect(setFlags).toHaveBeenLastCalledWith('--semi-space-growth-factor=2')
  })

  it('puts the default back when the task fails', async () => {
    await expect(withSmallYoungHeap(() => Promise.reject(new Error('failed')))).rejects.toThrow('failed')
    expect(setFlags).toHaveBeenLastCalledWith('--semi-space-growth-factor=2')
  })

  it.each(['--max-semi-space-size=16', '--max_semi_space_size=16'])('leaves the heap alone when NODE_OPTIONS holds %s', async (option) => {
    vi.stubEnv('NODE_OPTIONS', option)

    await expect(withSmallYoungHeap(async () => 'done')).resolves.toBe('done')
    expect(setFlags).not.toHaveBeenCalled()
  })

  it.each(['--semi-space-growth-factor=3', '--semi_space_growth_factor=3'])('leaves the heap alone when node starts with %s', async (option) => {
    vi.spyOn(process, 'execArgv', 'get').mockReturnValueOnce([option])

    await expect(withSmallYoungHeap(async () => 'done')).resolves.toBe('done')
    expect(setFlags).not.toHaveBeenCalled()
  })
})
