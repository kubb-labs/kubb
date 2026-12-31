import { mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { loadModule } from './load-module.ts'

const testDir = path.join(os.tmpdir(), 'kubb-test-loader')
const tsConfigPath = path.join(testDir, 'kubb.config.ts')
const namedExportPath = path.join(testDir, 'named.ts')

beforeAll(async () => {
  await mkdir(testDir, { recursive: true })
  // A `.js` config in an ESM package is the case Node's own `import()` would cache.
  await writeFile(path.join(testDir, 'package.json'), '{ "type": "module" }\n')
  await writeFile(tsConfigPath, "export default { name: 'loaded' }\n")
  await writeFile(namedExportPath, "export const value = 42\nexport default 'fallback'\n")
})

afterAll(async () => {
  await rm(testDir, { recursive: true, force: true })
})

describe('loadModule', () => {
  test('returns the default export when default is set, and the namespace otherwise', async () => {
    expect(await loadModule(tsConfigPath, { default: true })).toStrictEqual({ name: 'loaded' })
    const namespace = await loadModule<{ value: number; default: string }>(namedExportPath)
    expect({ value: namespace.value, default: namespace.default }).toStrictEqual({ value: 42, default: 'fallback' })
  })

  test.each(['js', 'cjs', 'ts'])('picks up an edit to a .%s config on the next load', async (extension) => {
    const filePath = path.join(testDir, `reload.config.${extension}`)
    const source = (name: string) => (extension === 'cjs' ? `module.exports = { name: '${name}' }\n` : `export default { name: '${name}' }\n`)

    await writeFile(filePath, source('before'))
    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'before' })

    await writeFile(filePath, source('after'))
    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'after' })
  })

  test('picks up an edit to a TypeScript file the config imports', async () => {
    const helperPath = path.join(testDir, 'helper.ts')
    const filePath = path.join(testDir, 'imports.config.js')

    await writeFile(helperPath, `export const name = 'before'\n`)
    await writeFile(filePath, `import { name } from './helper.ts'\n\nexport default { name }\n`)
    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'before' })

    await writeFile(helperPath, `export const name = 'after'\n`)
    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'after' })
  })

  test('resolves an import without an extension, a `.js` import of a TypeScript file, and a folder', async () => {
    const filePath = path.join(testDir, 'resolve.config.ts')

    await mkdir(path.join(testDir, 'folder'), { recursive: true })
    await writeFile(path.join(testDir, 'bare.ts'), `export const bare: string = 'bare'\n`)
    await writeFile(path.join(testDir, 'written.ts'), `export const written: string = 'written'\n`)
    await writeFile(path.join(testDir, 'folder', 'index.ts'), `export const folder: string = 'folder'\n`)
    await writeFile(
      filePath,
      `import { bare } from './bare'\nimport { written } from './written.js'\nimport { folder } from './folder'\n\nexport default [bare, written, folder]\n`,
    )

    expect(await loadModule(filePath, { default: true })).toStrictEqual(['bare', 'written', 'folder'])
  })

  test('runs an enum and a type-only import', async () => {
    const filePath = path.join(testDir, 'enum.config.ts')

    await writeFile(path.join(testDir, 'types.ts'), `export type Name = string\n`)
    await writeFile(
      filePath,
      `import type { Name } from './types.ts'\n\nenum Mode {\n  split,\n  single = 'single',\n}\n\nconst name: Name = Mode.single\n\nexport default { name, split: Mode.split, reverse: Mode[0] }\n`,
    )

    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'single', split: 0, reverse: 'split' })
  })

  test('loads a CommonJS config written in TypeScript', async () => {
    const filePath = path.join(testDir, 'commonjs.config.cts')

    await writeFile(filePath, `const path = require('node:path')\n\nmodule.exports = { name: path.basename(__filename) as string }\n`)

    expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'commonjs.config.cts' })
  })

  test('leaves the rest of the process alone: a failed import reports the file that is missing', async () => {
    const filePath = path.join(testDir, 'missing.config.ts')

    await writeFile(filePath, `import { nothing } from './not-there'\n\nexport default nothing\n`)

    await expect(loadModule(filePath, { default: true })).rejects.toMatchObject({ code: 'ERR_MODULE_NOT_FOUND' })
  })

  describe('in a CommonJS project', () => {
    const commonJsDir = path.join(testDir, 'commonjs')

    beforeAll(async () => {
      await mkdir(commonJsDir, { recursive: true })
      await writeFile(path.join(commonJsDir, 'package.json'), '{ "type": "commonjs" }\n')
    })

    test('loads a TypeScript config written with import and export', async () => {
      const filePath = path.join(commonJsDir, 'kubb.config.ts')

      await writeFile(path.join(commonJsDir, 'esm-helper.ts'), `export const name: string = 'esm'\n`)
      await writeFile(filePath, `import { name } from './esm-helper'\n\nexport default { name }\n`)

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'esm' })
    })

    test('loads a TypeScript config with a type import and module.exports', async () => {
      const filePath = path.join(commonJsDir, 'typed.config.ts')

      await writeFile(path.join(commonJsDir, 'typed-helper.ts'), `export type Named = { name: string }\n`)
      await writeFile(filePath, `import type { Named } from './typed-helper'\n\nconst config: Named = { name: 'typed' }\n\nmodule.exports = config\n`)

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'typed' })
    })

    test('gives a TypeScript config with export a require it only reads as a value', async () => {
      const filePath = path.join(commonJsDir, 'resolve.config.ts')

      await writeFile(path.join(commonJsDir, 'resolved.json'), '{}\n')
      await writeFile(filePath, `export default { file: require.resolve('./resolved.json') }\n`)

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ file: path.join(commonJsDir, 'resolved.json') })
    })

    test('gives a TypeScript config with import and export the CommonJS names it reads', async () => {
      const filePath = path.join(commonJsDir, 'globals.config.ts')

      await writeFile(path.join(commonJsDir, 'data.json'), '{ "name": "json" }\n')
      await writeFile(
        filePath,
        `import path from 'node:path'\n\nconst data = require('./data.json')\n\nexport default { name: data.name, file: path.basename(__filename), dir: __dirname }\n`,
      )

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'json', file: 'globals.config.ts', dir: commonJsDir })
    })

    test('leaves a name the config declares itself alone', async () => {
      const filePath = path.join(commonJsDir, 'declared.config.ts')

      await writeFile(filePath, `import path from 'node:path'\n\nconst __dirname = path.dirname('/a/b')\n\nexport default { dir: __dirname }\n`)

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ dir: '/a' })
    })

    test.each(['js', 'cjs', 'cts', 'ts'])('loads a .%s config written with require and module.exports', async (extension) => {
      const filePath = path.join(commonJsDir, `required.config.${extension}`)

      await writeFile(path.join(commonJsDir, 'required-helper.js'), `module.exports = { name: 'required' }\n`)
      await writeFile(filePath, `const helper = require('./required-helper')\n\nmodule.exports = { name: helper.name }\n`)

      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'required' })
    })

    test('picks up an edit to a file the config requires, also a TypeScript file without its extension', async () => {
      const helperPath = path.join(commonJsDir, 'edited-helper.ts')
      const filePath = path.join(commonJsDir, 'edited.config.cjs')

      await writeFile(helperPath, `const name: string = 'before'\n\nmodule.exports = { name }\n`)
      await writeFile(filePath, `const helper = require('./edited-helper')\n\nmodule.exports = { name: helper.name }\n`)
      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'before' })

      await writeFile(helperPath, `const name: string = 'after'\n\nmodule.exports = { name }\n`)
      expect(await loadModule(filePath, { default: true })).toStrictEqual({ name: 'after' })
    })
  })
})
