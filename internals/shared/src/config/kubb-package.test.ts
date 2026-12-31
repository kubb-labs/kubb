import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BUNDLED_PACKAGES } from './kubb-package.ts'

const kubbPackage = JSON.parse(readFileSync(new URL('../../../../packages/kubb/package.json', import.meta.url), 'utf8')) as {
  dependencies: Record<string, string>
}

describe('BUNDLED_PACKAGES', () => {
  it('lists every adapter and plugin the kubb package depends on', () => {
    const extensions = Object.keys(kubbPackage.dependencies).filter((name) => /^@kubb\/(adapter|plugin)-/.test(name))

    expect([...BUNDLED_PACKAGES].toSorted()).toStrictEqual(extensions.toSorted())
  })
})
