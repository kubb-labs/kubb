import { describe, expect, it, vi } from 'vitest'
import { loadBuild } from './load-build.ts'

describe('loadBuild', () => {
  it('loads createBuild from the installed @kubb/build', async () => {
    const createBuild = vi.fn()
    const load = vi.fn(async () => ({ createBuild }))

    await expect(loadBuild(load)).resolves.toEqual({ createBuild })
    expect(load).toHaveBeenCalledWith('@kubb/build')
  })

  it('fails with a missing dependency when the image has no @kubb/build', async () => {
    const missing = Object.assign(new Error("Cannot find package '@kubb/build' imported from /app/server.js"), { code: 'ERR_MODULE_NOT_FOUND' })

    await expect(loadBuild(async () => Promise.reject(missing))).rejects.toThrow('Missing dependency: @kubb/build')
  })

  it('rethrows any other import failure, such as a dependency @kubb/build cannot find', async () => {
    const broken = Object.assign(new Error("Cannot find package 'tsdown' imported from /app/node_modules/@kubb/build/dist/index.js"), {
      code: 'ERR_MODULE_NOT_FOUND',
    })
    const syntax = new SyntaxError('Unexpected token')

    await expect(loadBuild(async () => Promise.reject(broken))).rejects.toBe(broken)
    await expect(loadBuild(async () => Promise.reject(syntax))).rejects.toBe(syntax)
  })
})
