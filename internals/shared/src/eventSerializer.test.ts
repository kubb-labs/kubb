import path from 'node:path'
import type { Config, KubbHooks } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createEventSerializer, createRootPattern } from './eventSerializer.ts'

const root = path.resolve('/projects/app')
const config = { root, name: 'petStore', input: './petStore.yaml', plugins: [] } as unknown as Config
const generationStart = { config } as KubbHooks['kubb:generation:start'][0]

describe('createEventSerializer', () => {
  it('ends the parse step with the spec title, its node counts, and the input', () => {
    const serializer = createEventSerializer()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet Store' }, nodeCounts: { schemas: 6, operations: 7 } }

    expect(serializer.toEvent({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })).toStrictEqual({
      type: 'kubb:step:end',
      data: {
        step: 'parse',
        config: { name: 'petStore' },
        adapter: { name: 'oas' },
        nodeCounts: { schemas: 6, operations: 7 },
        title: 'Pet Store',
        input: './petStore.yaml',
      },
    })
  })

  it('sends the Kubb version and the capabilities of the runner with the start of a run', () => {
    const serializer = createEventSerializer({ kubbVersion: '5.1.0' })

    expect(serializer.toEvent({ type: 'kubb:generation:start', args: [generationStart] })).toStrictEqual({
      type: 'kubb:start',
      data: { command: 'generate', name: 'petStore', plugins: 0, kubbVersion: '5.1.0', capabilities: [] },
    })
  })

  it('turns a step hook into the event that names its step', () => {
    const serializer = createEventSerializer()

    expect(serializer.toEvent({ type: 'kubb:format:start', args: [] })).toStrictEqual({ type: 'kubb:step:start', data: { step: 'format' } })
    expect(serializer.toEvent({ type: 'kubb:commands:end', args: [] })).toStrictEqual({ type: 'kubb:step:end', data: { step: 'commands' } })
  })

  it('turns a plugin into an action of the plugins step', () => {
    const serializer = createEventSerializer()
    const end = { plugin: { name: 'plugin-ts' }, duration: 12, success: true } as KubbHooks['kubb:plugin:end'][0]

    expect(serializer.toEvent({ type: 'kubb:plugin:end', args: [end] })).toStrictEqual({
      type: 'kubb:action:end',
      data: { id: 'plugin:plugin-ts', kind: 'plugin', step: 'plugins', name: 'plugin-ts', duration: 12, success: true },
    })
  })

  it('turns a message into one with its level', () => {
    const serializer = createEventSerializer()

    expect(serializer.toEvent({ type: 'kubb:warn', args: [{ message: 'Careful', info: 'pet.ts' }] })).toStrictEqual({
      type: 'kubb:message',
      data: { level: 'warn', message: 'Careful', info: 'pet.ts' },
    })
  })

  it('sends no event for the end of a generation, which the summary covers', () => {
    const serializer = createEventSerializer()

    expect(serializer.toEvent({ type: 'kubb:generation:end', args: [{ config } as KubbHooks['kubb:generation:end'][0]] })).toBeNull()
  })

  it('sends a problem with its code and the docs page for it', () => {
    const serializer = createEventSerializer()
    const diagnostic = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'Could not find a definition.' }

    expect(serializer.toEvent({ type: 'kubb:diagnostic', args: [{ diagnostic } as KubbHooks['kubb:diagnostic'][0]] })).toMatchObject({
      type: 'kubb:diagnostic',
      data: { ...diagnostic, docsUrl: expect.stringContaining('#kubb-ref-not-found') },
    })
  })

  it('leaves the query of a URL input out, since it can hold a token', () => {
    const serializer = createEventSerializer()
    const ctx = {
      config: { ...config, input: 'https://example.com/openapi.json?token=secret' },
      adapter: { name: 'oas' },
      nodeCounts: { schemas: 0, operations: 0 },
    }

    expect(serializer.toEvent({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })).toMatchObject({
      data: { input: 'https://example.com/openapi.json' },
    })
  })

  it('cuts the project root from command arguments and messages once the generation started', () => {
    const serializer = createEventSerializer()
    const output = path.join(root, 'src', 'gen')
    serializer.toEvent({ type: 'kubb:generation:start', args: [generationStart] })

    expect(serializer.toEvent({ type: 'kubb:command:start', args: [{ id: 'a', command: 'oxfmt', args: [output] }] })).toStrictEqual({
      type: 'kubb:action:start',
      data: { kind: 'command', id: 'a', command: 'oxfmt', name: undefined, args: [path.join('src', 'gen')] },
    })
    expect(serializer.toEvent({ type: 'kubb:success', args: [{ message: `Formatting with oxfmt on ${output} successfully` }] })).toMatchObject({
      data: { message: `Formatting with oxfmt on ${path.join('src', 'gen')} successfully` },
    })
  })

  it('leaves a path alone that only holds the project root as a part of a longer name', () => {
    const serializer = createEventSerializer()
    serializer.toEvent({ type: 'kubb:generation:start', args: [generationStart] })
    const sibling = `${root}lication${path.sep}x`
    const nested = `${path.sep}home${root}`

    expect(serializer.toEvent({ type: 'kubb:info', args: [{ message: `${sibling} and ${nested} in ${root}` }] })).toMatchObject({
      data: { message: `${sibling} and ${nested} in .` },
    })
  })

  it('cuts the project root before the period that ends a sentence', () => {
    const serializer = createEventSerializer()
    serializer.toEvent({ type: 'kubb:generation:start', args: [generationStart] })

    expect(serializer.toEvent({ type: 'kubb:info', args: [{ message: `Formatted ${root}. Kept ${root}.bak` }] })).toMatchObject({
      data: { message: `Formatted .. Kept ${root}.bak` },
    })
  })

  it('cuts nothing for a filesystem root, which would break every URL', () => {
    const serializer = createEventSerializer()
    serializer.toEvent({
      type: 'kubb:generation:start',
      args: [{ config: { ...config, root: path.parse(root).root } } as KubbHooks['kubb:generation:start'][0]],
    })

    expect(serializer.toEvent({ type: 'kubb:info', args: [{ message: 'See https://kubb.dev/docs' }] })).toMatchObject({
      data: { message: 'See https://kubb.dev/docs' },
    })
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

    expect(serializer.toEvent({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })).toMatchObject({
      data: { input: path.join('specs', 'petStore.yaml') },
    })
  })

  it('strips terminal control codes from the spec title', () => {
    const serializer = createEventSerializer()
    const ctx = { config, adapter: { name: 'oas' }, meta: { title: 'Pet\u001b[2J Store' } }

    expect(serializer.toEvent({ type: 'kubb:build:start', args: [ctx as unknown as KubbHooks['kubb:build:start'][0]] })).toMatchObject({
      data: { title: 'Pet Store' },
    })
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

    expect(serializer.toEvent({ type: 'kubb:command:end', args: [end] })).toMatchObject({
      type: 'kubb:action:end',
      data: { kind: 'command', name: 'types', success: false, exitCode: 2, error: { message: 'failed', stack: undefined } },
    })
  })

  it('names the files a progress update wrote, relative to the project root', () => {
    const serializer = createEventSerializer()
    const file = { file: { path: path.join(root, 'src', 'gen', 'pet.ts') }, processed: 1, total: 3, percentage: 33, config }
    const update = { files: [file] } as unknown as KubbHooks['kubb:files:processing:update'][0]

    expect(serializer.toEvent({ type: 'kubb:files:processing:update', args: [update] })).toStrictEqual({
      type: 'kubb:step:progress',
      data: { step: 'files', completed: 1, total: 3, items: ['src/gen/pet.ts'] },
    })
  })

  it('leaves the credentials out of a URL that a stack quotes', () => {
    const serializer = createEventSerializer({ debug: true })
    const error = new TypeError('Cannot fetch https://user:hunter2@example.test/openapi.yaml')

    const event = serializer.toEvent({ type: 'kubb:error', args: [{ error }] })

    expect(event).toMatchObject({ type: 'kubb:message', data: { stack: expect.stringContaining('https://example.test/openapi.yaml') } })
    expect(event).toMatchObject({ data: { stack: expect.not.stringContaining('hunter2') } })
  })

  it('counts the unchanged files', () => {
    const serializer = createEventSerializer()
    const end = { files: [{}, {}], unchanged: ['a.ts'] } as unknown as KubbHooks['kubb:files:processing:end'][0]

    expect(serializer.toEvent({ type: 'kubb:files:processing:end', args: [end] })).toStrictEqual({
      type: 'kubb:step:end',
      data: { step: 'files', total: 2, unchanged: 1 },
    })
  })
})
