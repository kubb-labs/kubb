import path from 'node:path'
import type { Config, KubbHooks } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createEventSerializer, createRootPattern } from './eventSerializer.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: './petStore.yaml', plugins: [] } as unknown as Config

describe('createEventSerializer', () => {
  it('sends the spec title, its node counts, and the input with the build start', () => {
    const serializer = createEventSerializer()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet Store' }, nodeCounts: { schemas: 6, operations: 7 } }

    expect(serializer.serialize({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })).toStrictEqual([
      { config: { name: 'petStore' }, adapter: { name: 'oas' }, nodeCounts: { schemas: 6, operations: 7 }, title: 'Pet Store', input: './petStore.yaml' },
    ])
  })

  it('sends the Kubb version and the capabilities of the runner with the start of a run', () => {
    const serializer = createEventSerializer({ kubbVersion: '5.1.0' })

    expect(serializer.toEvent({ type: 'kubb:generation:start', args: [{ config } as KubbHooks['kubb:generation:start'][0]] })).toStrictEqual({
      type: 'kubb:start',
      data: { command: 'generate', name: 'petStore', plugins: 0, kubbVersion: '5.1.0', capabilities: [] },
    })
  })

  it('leaves the query of a URL input out, since it can hold a token', () => {
    const serializer = createEventSerializer()
    const ctx = {
      config: { ...config, input: 'https://example.com/openapi.json?token=secret' },
      adapter: { name: 'oas' },
      nodeCounts: { schemas: 0, operations: 0 },
    }

    expect(serializer.serialize({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })[0].input).toBe(
      'https://example.com/openapi.json',
    )
  })

  it('cuts the project root from command arguments and messages once the generation started', () => {
    const serializer = createEventSerializer()
    const output = path.join(root, 'src', 'gen')
    serializer.serialize({ type: 'kubb:generation:start', args: [{ config } as KubbHooks['kubb:generation:start'][0]] })

    expect(serializer.serialize({ type: 'kubb:command:start', args: [{ id: 'a', command: 'oxfmt', args: [output] }] })).toStrictEqual([
      { id: 'a', command: 'oxfmt', name: undefined, args: [path.join('src', 'gen')] },
    ])
    expect(serializer.serialize({ type: 'kubb:success', args: [{ message: `Formatting with oxfmt on ${output} successfully` }] })[0].message).toBe(
      `Formatting with oxfmt on ${path.join('src', 'gen')} successfully`,
    )
  })

  it('leaves a path alone that only holds the project root as a part of a longer name', () => {
    const serializer = createEventSerializer()
    serializer.serialize({ type: 'kubb:generation:start', args: [{ config } as KubbHooks['kubb:generation:start'][0]] })
    const sibling = `${root}lication${path.sep}x`
    const nested = `${path.sep}home${root}`

    expect(serializer.serialize({ type: 'kubb:info', args: [{ message: `${sibling} and ${nested} in ${root}` }] })[0].message).toBe(
      `${sibling} and ${nested} in .`,
    )
  })

  it('cuts the project root before the period that ends a sentence', () => {
    const serializer = createEventSerializer()
    serializer.serialize({ type: 'kubb:generation:start', args: [{ config } as KubbHooks['kubb:generation:start'][0]] })

    expect(serializer.serialize({ type: 'kubb:info', args: [{ message: `Formatted ${root}. Kept ${root}.bak` }] })[0].message).toBe(
      `Formatted .. Kept ${root}.bak`,
    )
  })

  it('cuts nothing for a filesystem root, which would break every URL', () => {
    const serializer = createEventSerializer()
    serializer.serialize({
      type: 'kubb:generation:start',
      args: [{ config: { ...config, root: path.parse(root).root } } as KubbHooks['kubb:generation:start'][0]],
    })

    expect(serializer.serialize({ type: 'kubb:info', args: [{ message: 'See https://kubb.dev/docs' }] })[0].message).toBe('See https://kubb.dev/docs')
  })

  it('matches a Windows root with either separator and in any letter case', () => {
    const pattern = createRootPattern({ root: 'C:\\proj\\app', pathApi: path.win32 })

    expect('C:\\proj\\app\\src c:/proj/app/gen C:\\proj\\application'.replace(pattern!, (_match, separator?: string) => (separator ? '' : '.'))).toBe(
      'src gen C:\\proj\\application',
    )
  })

  it('sends an absolute file input relative to the project root', () => {
    const serializer = createEventSerializer()
    const ctx = { config: { ...config, input: path.join(root, 'specs', 'petStore.yaml') }, adapter: { name: 'oas' } }

    expect(serializer.serialize({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })[0].input).toBe(
      path.join('specs', 'petStore.yaml'),
    )
  })

  it('strips terminal control codes from the spec title', () => {
    const serializer = createEventSerializer()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet\u001b[2J Store' } }

    expect(serializer.serialize({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })[0].title).toBe('Pet Store')
  })

  it('sends the exit code and the name of a failed command', () => {
    const serializer = createEventSerializer()
    const end = {
      id: 'a',
      command: 'tsc',
      name: 'types',
      args: [],
      success: false,
      error: new Error('failed'),
      exitCode: 2,
    } as KubbHooks['kubb:command:end'][0]

    expect(serializer.serialize({ type: 'kubb:command:end', args: [end] })[0]).toMatchObject({
      name: 'types',
      success: false,
      exitCode: 2,
      error: { message: 'failed', stack: undefined },
    })
  })

  it('leaves the credentials out of a URL that a stack quotes', () => {
    const serializer = createEventSerializer({ debug: true })
    const error = new TypeError('Cannot fetch https://user:hunter2@example.test/openapi.yaml')

    const [{ stack }] = serializer.serialize({ type: 'kubb:error', args: [{ error }] })

    expect(stack).toContain('https://example.test/openapi.yaml')
    expect(stack).not.toContain('hunter2')
  })

  it('counts the unchanged files', () => {
    const serializer = createEventSerializer()
    const end = { files: [{}, {}], unchanged: ['a.ts'] } as unknown as KubbHooks['kubb:files:processing:end'][0]

    expect(serializer.serialize({ type: 'kubb:files:processing:end', args: [end] })).toStrictEqual([{ total: 2, unchanged: 1 }])
  })
})
