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

const { aggregate } = await import('./index.mjs')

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
