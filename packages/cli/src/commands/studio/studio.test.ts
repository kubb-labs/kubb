import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadStudio } from './studio.ts'

function notFound(specifier: string): Error {
  return Object.assign(new Error(`Cannot find package '${specifier}' imported from /project/node_modules/@kubb/cli/dist/index.js`), {
    code: 'ERR_MODULE_NOT_FOUND',
  })
}

describe('loadStudio', () => {
  afterEach(() => {
    process.exitCode = undefined
  })

  it('resolves the command of @kubb/studio', async () => {
    await expect(loadStudio()).resolves.toMatchObject({ command: { name: 'studio' } })
  })

  it('prints how to install @kubb/studio when it is missing', async () => {
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(loadStudio({ load: () => Promise.reject(notFound('@kubb/studio')) })).resolves.toBeUndefined()

    expect(error.mock.calls.flat().join('\n')).toMatch(/KUBB_MISSING_DEPENDENCY.*npm i -D @kubb\/studio@/s)
    expect(process.exitCode).toBe(1)
  })

  it('prints the missing @kubb/studio as one line of JSON with json', async () => {
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})

    await loadStudio({ load: () => Promise.reject(notFound('@kubb/studio')), json: true })

    expect(error).toHaveBeenCalledOnce()
    expect(JSON.parse(String(error.mock.calls[0]?.[0]))).toMatchObject({ status: 'error', reason: 'missing_dependency' })
    expect(process.exitCode).toBe(1)
  })

  it('rejects with the original error when a dependency of @kubb/studio is missing', async () => {
    await expect(loadStudio({ load: () => Promise.reject(notFound('capnweb')) })).rejects.toThrow("Cannot find package 'capnweb'")
  })
})
