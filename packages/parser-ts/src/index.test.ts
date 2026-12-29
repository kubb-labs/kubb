import { ast } from '@kubb/ast'
import { createKubb } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { parserTs, parserTsx } from './index.ts'

const file = ast.factory.createFile({
  path: '/src/foo.ts',
  baseName: 'foo.ts',
  imports: [ast.factory.createImport({ names: [{ name: 'Pet' }], path: '/src/pet.ts', root: '/src/foo.ts' })],
  sources: [ast.factory.createSource({ nodes: [ast.factory.createText('const a: Pet = {}')] })],
})

describe('parserTs', () => {
  it('prints a file with the extension it was given', () => {
    expect(parserTs().parse(file)).toBe("import { Pet } from './pet'\n\nconst a: Pet = {}")
    expect(parserTs({ extension: { '.ts': '.ts' } }).parse(file)).toBe("import { Pet } from './pet.ts'\n\nconst a: Pet = {}")
  })

  it('matches .ts files, and parserTsx matches .tsx files', () => {
    expect(parserTs().match({ ...file, extname: '.ts' })).toBe(true)
    expect(parserTsx().match({ ...file, extname: '.tsx' })).toBe(true)
    expect(parserTsx().match({ ...file, extname: '.ts' })).toBe(false)
  })

  it('sets output.extension when a config still lists it in parsers', () => {
    const kubb = createKubb({
      input: { path: './petStore.yaml' },
      output: { path: './gen' },
      parsers: [parserTs({ extension: { '.ts': '.js' } }), parserTsx()],
    })

    expect(kubb.config.output.extension).toEqual({ '.ts': '.js' })
  })
})
