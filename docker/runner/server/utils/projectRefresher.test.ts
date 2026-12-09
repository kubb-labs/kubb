import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProjectRefresher } from './projectRefresher.ts'

const manifest = { dependencies: { '@kubb/plugin-ts': '^6.0.0', '@kubb/studio': '^5.28.6', kubb: '^5.28.6', tinyexec: '1.3.1' } }
const lock = JSON.stringify({
  packages: {
    'node_modules/@kubb/plugin-ts': { version: '6.0.4' },
    'node_modules/@kubb/studio': { version: '5.28.6' },
    'node_modules/kubb': { version: '5.28.6' },
  },
})

let dir: string
let root: string
let image: string

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'kubb-runner-refresh-'))
  root = path.join(dir, 'project')
  image = path.join(dir, 'image')
  mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  mkdirSync(image)
  writeFileSync(path.join(image, 'package.json'), JSON.stringify(manifest))
  writeFileSync(path.join(image, 'package-lock.json'), lock)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const stamp = () => path.join(root, 'node_modules', '.kubb-image')

describe('createProjectRefresher', () => {
  it('installs the image core packages at their locked versions in KUBB_RUNNER_ROOT, and stamps it', () => {
    using _ = vi.spyOn(console, 'log').mockImplementation(() => {})
    const run = vi.fn()

    createProjectRefresher({ image, env: { KUBB_RUNNER_ROOT: root }, run }).refresh()

    expect(run.mock.calls).toStrictEqual([
      [
        {
          command: 'npm',
          args: ['install', '@kubb/studio@5.28.6', 'kubb@5.28.6', 'tinyexec@1.3.1', '--legacy-peer-deps', '--no-audit', '--no-fund'],
          cwd: root,
        },
      ],
    ])
    expect(readFileSync(stamp(), 'utf8')).toBe(lock)
  })

  it('does nothing when the project was refreshed from this image', () => {
    writeFileSync(stamp(), lock)
    const run = vi.fn()

    createProjectRefresher({ image, env: { KUBB_RUNNER_ROOT: root }, run }).refresh()

    expect(run).not.toHaveBeenCalled()
  })

  it('keeps the old stamp when the install fails, so the next start tries again', () => {
    using _ = vi.spyOn(console, 'log').mockImplementation(() => {})
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})
    writeFileSync(stamp(), 'an older lockfile')
    const run = vi.fn(() => {
      throw new Error('npm ERR! network timeout')
    })

    expect(() => createProjectRefresher({ image, env: { KUBB_RUNNER_ROOT: root }, run }).refresh()).not.toThrow()

    expect(readFileSync(stamp(), 'utf8')).toBe('an older lockfile')
    expect(error).toHaveBeenCalledWith('[kubb-runner] Could not refresh the project packages:', 'npm ERR! network timeout')
  })
})
