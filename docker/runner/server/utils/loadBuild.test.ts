import { describe, expect, it, vi } from 'vitest'
import { loadBuild } from './loadBuild.ts'

describe('loadBuild', () => {
  it('loads createBuild from the installed @kubb/build', async () => {
    const createBuild = vi.fn()
    const load = vi.fn(async () => ({ createBuild }))

    await expect(loadBuild(load)).resolves.toEqual({ createBuild })
    expect(load).toHaveBeenCalledWith('@kubb/build')
  })

  it('fails with a missing dependency when the image has no @kubb/build', async () => {
    await expect(loadBuild(async () => Promise.reject(new Error('Cannot find package')))).rejects.toThrow('Missing dependency: @kubb/build')
  })
})
