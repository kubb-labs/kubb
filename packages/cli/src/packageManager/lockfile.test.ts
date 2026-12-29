import { describe, expect, it } from 'vitest'
import { lockfileIntegrity } from './lockfile.ts'

// Trimmed from lockfiles that npm 11, pnpm 10, yarn 1, and bun 1 wrote for these two packages.
const zod = 'sha512-WDTlVTyvFivSOuyvMeedzg2hdoBLZ3f1uNVuEida2Rl9BrfjrIRjWA/VZIrMRLvSwJYCAlCRA3usDt1THytxWQ=='
const isNumber = 'sha512-41Cifkg6e8TylSpdtTpeLVMqvSBEVzTttHvERD741+pnZ8ANv0004MRL43QKPDlK9cGvNp6NZWZUBlbGXYxxng=='

const lockfiles = {
  npm: JSON.stringify({
    lockfileVersion: 3,
    packages: {
      '': { name: 'x' },
      'node_modules/@acme/plugin-zod': { version: '7.0.0', integrity: zod },
      'node_modules/is-number': { version: '7.0.0', integrity: isNumber },
    },
  }),
  pnpm: `lockfileVersion: '9.0'

packages:

  '@acme/plugin-zod@7.0.0':
    resolution: {integrity: ${zod}}
    engines: {node: '>=18'}

  is-number@7.0.0:
    resolution: {integrity: ${isNumber}}
    engines: {node: '>=0.12.0'}

snapshots:

  is-number@7.0.0: {}
`,
  yarn: `# yarn lockfile v1


"@acme/plugin-zod@7.0.0", "@acme/plugin-zod@^7.0.0":
  version "7.0.0"
  resolved "https://registry.yarnpkg.com/@acme/plugin-zod/-/plugin-zod-7.0.0.tgz"
  integrity ${zod}

is-number@7.0.0:
  version "7.0.0"
  resolved "https://registry.yarnpkg.com/is-number/-/is-number-7.0.0.tgz"
  integrity ${isNumber}
`,
  bun: `{
  "lockfileVersion": 1,
  "packages": {
    "@acme/plugin-zod": ["@acme/plugin-zod@7.0.0", "", {}, "${zod}"],

    "is-number": ["is-number@7.0.0", "", {}, "${isNumber}"],
  }
}
`,
} as const

describe('lockfileIntegrity', () => {
  it.each(Object.entries(lockfiles) as Array<[keyof typeof lockfiles, string]>)('reads the hash from a %s lockfile', (agent, text) => {
    expect(lockfileIntegrity({ agent, text, name: '@acme/plugin-zod', version: '7.0.0' })).toBe(zod)
    expect(lockfileIntegrity({ agent, text, name: 'is-number', version: '7.0.0' })).toBe(isNumber)
    expect(lockfileIntegrity({ agent, text, name: 'is-number', version: '6.0.0' })).toBeUndefined()
  })

  it('reads no hash from a Yarn Berry lockfile, which records its own checksum', () => {
    const text = `__metadata:\n  version: 8\n\n"is-number@npm:7.0.0":\n  version: 7.0.0\n  checksum: 10c0/abc\n`
    expect(lockfileIntegrity({ agent: 'yarn@berry', text, name: 'is-number', version: '7.0.0' })).toBeUndefined()
  })

  it('reads no hash for a bun entry without one, rather than the next entry', () => {
    const text = `"a": ["a@1.0.0", "github:acme/a#abc", {}],\n"b": ["b@1.0.0", "", {}, "${isNumber}"],`
    expect(lockfileIntegrity({ agent: 'bun', text, name: 'a', version: '1.0.0' })).toBeUndefined()
  })
})
