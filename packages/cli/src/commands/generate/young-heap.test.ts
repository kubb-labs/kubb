import v8 from 'node:v8'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withSmallYoungHeap } from './young-heap.ts'

describe('withSmallYoungHeap', () => {
  const setFlags = vi.spyOn(v8, 'setFlagsFromString')

  beforeEach(() => {
    vi.stubEnv('NODE_OPTIONS', '')
    vi.spyOn(process, 'execArgv', 'get').mockReturnValue([])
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

  describe('on a large run', () => {
    const MB = 1024 * 1024
    const heapStatistics = vi.spyOn(v8, 'getHeapStatistics')
    const spaceStatistics = vi.spyOn(v8, 'getHeapSpaceStatistics')
    const setHeap = ({ used, young }: { used: number; young: number }) => {
      heapStatistics.mockReturnValue({ used_heap_size: used * MB } as v8.HeapInfo)
      spaceStatistics.mockReturnValue([{ space_name: 'new_space', space_size: young * MB } as v8.HeapSpaceInfo])
    }

    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('lets the heap grow up to 32 MB, then checks no more', async () => {
      await withSmallYoungHeap(async () => {
        setHeap({ used: 120, young: 8 })
        vi.advanceTimersByTime(100)
        expect(setFlags.mock.calls).toStrictEqual([['--semi-space-growth-factor=1']])

        setHeap({ used: 200, young: 8 })
        vi.advanceTimersByTime(25)
        expect(setFlags).toHaveBeenLastCalledWith('--semi-space-growth-factor=2')

        setHeap({ used: 200, young: 32 })
        vi.advanceTimersByTime(25)
        expect(setFlags).toHaveBeenLastCalledWith('--semi-space-growth-factor=1')
        expect(vi.getTimerCount()).toBe(0)
      })
    })

    it('stops the checks when the task ends first', async () => {
      setHeap({ used: 120, young: 8 })

      await withSmallYoungHeap(async () => 'done')

      expect(vi.getTimerCount()).toBe(0)
    })
  })
})
