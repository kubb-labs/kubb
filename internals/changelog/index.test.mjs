import { describe, expect, it } from 'vitest'
import { buildBlock } from './index.mjs'

describe('buildBlock', () => {
  it('puts the links behind the headline of an entry that ends with a code block', () => {
    const entry = [
      '- [#1](https://github.com/kubb-labs/kubb/pull/1) Thanks [@user](https://github.com/user)! - Rename `a` to `b`.',
      '',
      '  ```diff',
      '  - a',
      '  + b',
      '  ```',
    ].join('\n')

    const block = buildBlock({ version: '1.0.0', byPackage: new Map([['kubb', new Map([['patch', [entry]]])]]), contributors: [] })

    expect(block.split('\n').slice(6)).toStrictEqual([
      '- Rename `a` to `b`. ([#1](https://github.com/kubb-labs/kubb/pull/1))',
      '',
      '  ```diff',
      '  - a',
      '  + b',
      '  ```',
      '',
    ])
  })
})
