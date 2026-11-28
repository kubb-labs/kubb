import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@changesets/changelog-github', () => ({
  default: {
    getReleaseLine: vi.fn(async (changeset) => {
      if (changeset.summary === 'offline') throw new Error('GITHUB_TOKEN is not set')
      return `- [#12](https://github.com/kubb-labs/kubb/pull/12) [\`abc1234\`](https://github.com/kubb-labs/kubb/commit/abc1234) Thanks [@octo](https://github.com/octo)! - ${changeset.summary}`
    }),
  },
}))

const { aggregate, buildBlock, flush, getReleaseLine } = await import('./index.mjs')

afterEach(() => {
  process.exitCode = undefined
  vi.restoreAllMocks()
})

describe('aggregate', () => {
  it('lists a changeset under every package it releases, with its bump type', () => {
    const { byPackage, contributors } = aggregate([
      { packages: { '@kubb/core': 'minor', '@kubb/cli': 'patch' }, line: '- Thanks [@octo](https://github.com/octo)! - Shared change' },
    ])

    expect(byPackage.get('@kubb/core')?.get('minor')).toHaveLength(1)
    expect(byPackage.get('@kubb/cli')?.get('patch')).toHaveLength(1)
    expect(contributors).toStrictEqual(['octo'])
  })
})

describe('buildBlock', () => {
  it('renders packages sorted, types in order, with links and contributors', () => {
    const line = '- [#12](https://github.com/kubb-labs/kubb/pull/12) Thanks [@octo](https://github.com/octo)! - Fix the thing'
    const { byPackage, contributors } = aggregate([
      { packages: { kubb: 'patch' }, line },
      { packages: { '@kubb/core': 'minor' }, line },
    ])

    const block = buildBlock({ version: '5.1.0', byPackage, contributors })

    expect(block).toMatch(/^## v5\.1\.0 — /)
    expect(block.indexOf('### @kubb/core')).toBeLessThan(block.indexOf('### kubb'))
    expect(block).toContain('#### Features\n\n- Fix the thing ([#12](https://github.com/kubb-labs/kubb/pull/12))')
    expect(block).toContain('[@octo](https://github.com/octo)')
  })
})

describe('getReleaseLine and flush', () => {
  it('fails the command, without dropping the entry, when the GitHub links cannot be fetched', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-changelog-'))
    try {
      const versionPackage = path.join(dir, 'package.json')
      const rootChangelog = path.join(dir, 'CHANGELOG.md')
      fs.writeFileSync(versionPackage, JSON.stringify({ version: '5.1.0' }))

      await getReleaseLine({ id: 'offline-1', summary: 'offline', releases: [{ name: '@kubb/core', type: 'patch' }] }, 'patch', {
        versionPackage,
        rootChangelog,
      })
      flush()

      expect(process.exitCode).toBe(1)
      expect(error).toHaveBeenCalledWith(expect.stringContaining('GITHUB_TOKEN is not set'))
      expect(fs.readFileSync(rootChangelog, 'utf8')).toContain('- offline')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fails the command when the version cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-changelog-'))
    try {
      const rootChangelog = path.join(dir, 'CHANGELOG.md')

      await getReleaseLine({ id: 'online-1', summary: 'Fix', releases: [{ name: '@kubb/core', type: 'patch' }] }, 'patch', {
        versionPackage: path.join(dir, 'missing.json'),
        rootChangelog,
      })
      flush()

      expect(process.exitCode).toBe(1)
      expect(error).toHaveBeenCalledWith(expect.stringContaining('was not written'))
      expect(fs.existsSync(rootChangelog)).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
