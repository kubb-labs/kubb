import path from 'node:path'
import type { Config, KubbHooks } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createGenerationProjections, createRootPattern } from './generationProjections.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: './petStore.yaml', plugins: [] } as unknown as Config

describe('createGenerationProjections', () => {
  it('sends the spec title, its node counts, and the input with the build start', () => {
    const projections = createGenerationProjections()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet Store' }, nodeCounts: { schemas: 6, operations: 7 } }

    expect(projections['kubb:build:start'](ctx as unknown as KubbHooks['kubb:build:start'][0])).toStrictEqual([
      { config: { name: 'petStore' }, adapter: { name: 'oas' }, nodeCounts: { schemas: 6, operations: 7 }, title: 'Pet Store', input: './petStore.yaml' },
    ])
  })

  it('leaves the query of a URL input out, since it can hold a token', () => {
    const projections = createGenerationProjections()
    const ctx = {
      config: { ...config, input: 'https://example.com/openapi.json?token=secret' },
      adapter: { name: 'oas' },
      nodeCounts: { schemas: 0, operations: 0 },
    }

    expect(projections['kubb:build:start'](ctx as unknown as KubbHooks['kubb:build:start'][0])[0].input).toBe('https://example.com/openapi.json')
  })

  it('cuts the project root from command arguments and messages once the generation started', () => {
    const projections = createGenerationProjections()
    const output = path.join(root, 'src', 'gen')
    projections['kubb:generation:start']({ config } as KubbHooks['kubb:generation:start'][0])

    expect(projections['kubb:command:start']({ id: 'a', command: 'oxfmt', args: [output] })).toStrictEqual([
      { id: 'a', command: 'oxfmt', name: undefined, args: [path.join('src', 'gen')] },
    ])
    expect(projections['kubb:success']({ message: `Formatting with oxfmt on ${output} successfully` })[0].message).toBe(
      `Formatting with oxfmt on ${path.join('src', 'gen')} successfully`,
    )
  })

  it('leaves a path alone that only holds the project root as a part of a longer name', () => {
    const projections = createGenerationProjections()
    projections['kubb:generation:start']({ config } as KubbHooks['kubb:generation:start'][0])
    const sibling = `${root}lication${path.sep}x`
    const nested = `${path.sep}home${root}`

    expect(projections['kubb:info']({ message: `${sibling} and ${nested} in ${root}` })[0].message).toBe(`${sibling} and ${nested} in .`)
  })

  it('cuts the project root before the period that ends a sentence', () => {
    const projections = createGenerationProjections()
    projections['kubb:generation:start']({ config } as KubbHooks['kubb:generation:start'][0])

    expect(projections['kubb:info']({ message: `Formatted ${root}. Kept ${root}.bak` })[0].message).toBe(`Formatted .. Kept ${root}.bak`)
  })

  it('cuts nothing for a filesystem root, which would break every URL', () => {
    const projections = createGenerationProjections()
    projections['kubb:generation:start']({ config: { ...config, root: path.parse(root).root } } as KubbHooks['kubb:generation:start'][0])

    expect(projections['kubb:info']({ message: 'See https://kubb.dev/docs' })[0].message).toBe('See https://kubb.dev/docs')
  })

  it('matches a Windows root with either separator and in any letter case', () => {
    const pattern = createRootPattern({ root: 'C:\\proj\\app', pathApi: path.win32 })

    expect('C:\\proj\\app\\src c:/proj/app/gen C:\\proj\\application'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      'src gen C:\\proj\\application',
    )
  })

  it('sends an absolute file input relative to the project root', () => {
    const projections = createGenerationProjections()
    const ctx = { config: { ...config, input: path.join(root, 'specs', 'petStore.yaml') }, adapter: { name: 'oas' } }

    expect(projections['kubb:build:start'](ctx as unknown as KubbHooks['kubb:build:start'][0])[0].input).toBe(path.join('specs', 'petStore.yaml'))
  })

  it('strips terminal control codes from the spec title', () => {
    const projections = createGenerationProjections()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet\u001b[2J Store' } }

    expect(projections['kubb:build:start'](ctx as unknown as KubbHooks['kubb:build:start'][0])[0].title).toBe('Pet Store')
  })

  it('sends the exit code and the name of a failed command', () => {
    const projections = createGenerationProjections()
    const end = {
      id: 'a',
      command: 'tsc',
      name: 'types',
      args: [],
      success: false,
      error: new Error('failed'),
      exitCode: 2,
    } as KubbHooks['kubb:command:end'][0]

    expect(projections['kubb:command:end'](end)[0]).toMatchObject({
      name: 'types',
      success: false,
      exitCode: 2,
      error: { message: 'failed', stack: undefined },
    })
  })

  it('counts the unchanged files', () => {
    const projections = createGenerationProjections()
    const end = { files: [{}, {}], unchanged: ['a.ts'] } as unknown as KubbHooks['kubb:files:processing:end'][0]

    expect(projections['kubb:files:processing:end'](end)).toStrictEqual([{ total: 2, unchanged: 1 }])
  })
})
