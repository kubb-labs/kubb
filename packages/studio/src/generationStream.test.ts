import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { type Adapter, type Config, Hookable, type KubbHooks, runHook } from '@kubb/core'
import { afterEach, describe, expect, it } from 'vitest'
import { createGenerationStream, GenerationStream } from './generationStream.ts'

// The payload of an event under the older names, which carry it as the one item of a list.
function payloadOf(event: { data: unknown } | undefined): unknown {
  return Array.isArray(event?.data) ? event.data[0] : undefined
}

describe('Generation event stream', () => {
  it('serializes an error without its stack for a waiting reader and skips core hooks outside the public catalog', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1' })
    const reader = generation.stream.getReader()
    const reading = reader.read()

    await hooks.callHook('kubb:setup:start')
    await hooks.callHook('kubb:error', { error: new Error('broken') })
    await generation.close()

    await expect(reading).resolves.toStrictEqual({
      done: false,
      value: {
        version: 1,
        run: { id: 'run-1' },
        type: 'kubb:error',
        data: [{ message: 'broken', stack: undefined }],
        timestamp: expect.any(Number),
      },
    })
    await expect(reader.read()).resolves.toStrictEqual({ done: true, value: undefined })
  })

  it('sends the newer event names on version 2, and nothing for a hook they leave out', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1', eventVersion: 2 })
    const reader = generation.stream.getReader()
    const reading = reader.read()

    await hooks.callHook('kubb:lifecycle:end')
    await hooks.callHook('kubb:format:start')
    await generation.close()

    await expect(reading).resolves.toStrictEqual({
      done: false,
      value: { version: 2, run: { id: 'run-1' }, type: 'kubb:step:start', data: { step: 'format' }, timestamp: expect.any(Number) },
    })
    await expect(reader.read()).resolves.toStrictEqual({ done: true, value: undefined })
  })

  it('sends error stacks only in debug mode', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = new GenerationStream({ hooks, runId: 'run-1', debug: true })

    await hooks.callHook('kubb:error', { error: new Error('broken') })
    await generation.close()

    const [event] = await Array.fromAsync(generation.stream)
    expect(event?.data).toStrictEqual([{ message: 'broken', stack: expect.stringContaining('broken') }])
  })

  it.each([
    { debug: false, stack: undefined },
    { debug: true, stack: expect.stringContaining('broken') },
  ])('sends diagnostic and hook error stacks only when debug is $debug', async ({ debug, stack }) => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1', debug })

    await hooks.callHook('kubb:diagnostic', {
      diagnostic: { code: 'KUBB_UNKNOWN', severity: 'error', message: 'broken', cause: new Error('broken') },
    } as unknown as KubbHooks['kubb:diagnostic'][0])
    await hooks.callHook('kubb:command:end', {
      id: 'h1',
      command: 'echo',
      success: false,
      error: new Error('broken'),
    } as unknown as KubbHooks['kubb:command:end'][0])
    await generation.close()

    const events = await Array.fromAsync(generation.stream)
    expect(events.find((event) => event.type === 'kubb:diagnostic')?.data).toMatchObject([{ stack }])
    expect(events.find((event) => event.type === 'kubb:command:end')?.data).toMatchObject([{ error: { stack } }])
  })

  it('strips terminal escape codes from error, diagnostic, and hook texts', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1', debug: true })
    const red = (text: string) => `\u001b[31m${text}\u001b[39m`
    const error = Object.assign(new Error(red('broken')), { stack: red('stack') })

    await hooks.callHook('kubb:error', { error })
    await hooks.callHook('kubb:diagnostic', {
      diagnostic: { code: 'KUBB_PLUGIN_FAILED', severity: 'error', message: red('broken'), help: red('fix it'), cause: error },
    } as unknown as KubbHooks['kubb:diagnostic'][0])
    await hooks.callHook('kubb:command:line', { id: 'h1', line: red('line') } as unknown as KubbHooks['kubb:command:line'][0])
    await hooks.callHook('kubb:command:end', { id: 'h1', command: 'echo', success: false, error } as unknown as KubbHooks['kubb:command:end'][0])
    await generation.close()

    const events = await Array.fromAsync(generation.stream)
    expect(JSON.stringify(events.map((event) => event.data))).not.toContain('\\u001b')
    expect(events.find((event) => event.type === 'kubb:diagnostic')?.data).toMatchObject([{ message: 'broken', help: 'fix it', stack: 'stack' }])
  })

  it('keeps errors when progress fills the event queue', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1' })

    for (let i = 0; i < 1_025; i++) await hooks.callHook('kubb:info', { message: `step ${i}` })
    await hooks.callHook('kubb:error', { error: new Error('broken') })
    await generation.close()

    const events = await Array.fromAsync(generation.stream)
    expect(events.length).toBeLessThan(1_024)
    expect(events.at(-1)?.type).toBe('kubb:error')
  })

  it('lets the event loop run after a step event, so a run busy rendering in memory still sends it', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1' })
    let ticked = false
    setImmediate(() => {
      ticked = true
    })

    await hooks.callHook('kubb:lint:start')
    await generation.close()

    expect(ticked).toBe(true)
  })

  it('strips terminal styling from messages, which core writes for a console', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1' })

    await hooks.callHook('kubb:success', { message: 'Formatting with \u001b[2mprettier\u001b[22m successfully' })
    await generation.close()

    const events = await Array.fromAsync(generation.stream)
    expect(payloadOf(events[0])).toStrictEqual({ message: 'Formatting with prettier successfully', info: undefined })
  })
})

describe('hook events from a command core runs', () => {
  let dir: string | undefined
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('publishes hook:start, one hook:line per stdout line and a successful hook:end under one id', async () => {
    const hooks = new Hookable<KubbHooks>()
    const generation = createGenerationStream({ hooks, runId: 'run-1' })
    const args = ['-e', "console.log('first');console.log('second')"]

    await runHook({ hooks, command: process.execPath, args })
    await generation.close()

    const events = await Array.fromAsync(generation.stream)
    const id = (payloadOf(events[0]) as { id?: string } | undefined)?.id
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(events.map((event) => [event.type, payloadOf(event)])).toStrictEqual([
      ['kubb:command:start', { id, command: process.execPath, name: undefined, args }],
      ['kubb:command:line', { id, line: 'first' }],
      ['kubb:command:line', { id, line: 'second' }],
      ['kubb:command:end', { id, command: process.execPath, name: undefined, args, success: true, exitCode: undefined, error: undefined }],
    ])
  })

  it('sends where a diagnostic sits in a spec inside the root, and leaves it out for a spec outside it', async () => {
    // Places the pointer at the first occurrence of its last token in the source.
    const adapter = {
      locate: (source: string, location: { pointer: string }) => {
        const start = source.indexOf(location.pointer.split('/').at(-1)!)
        return start === -1 ? undefined : { start, end: start + 3 }
      },
    } as unknown as Adapter
    const root = await mkdtemp(path.join(tmpdir(), 'kubb-stream-'))
    dir = root
    await mkdir(path.join(root, 'app', 'specs'), { recursive: true })
    await writeFile(path.join(root, 'app', 'specs', 'openapi.yaml'), 'openapi: 3.1.0\ncomponents:\n  Pet: {}\n')
    await writeFile(path.join(root, 'outside.yaml'), 'Pet: {}\n')

    const positionFor = async (input: string) => {
      const hooks = new Hookable<KubbHooks>()
      const generation = createGenerationStream({ hooks, runId: 'run-1' })
      const config = { root: path.join(root, 'app'), input, adapter, plugins: [] } as unknown as Config
      await hooks.callHook('kubb:generation:start', { config } as unknown as KubbHooks['kubb:generation:start'][0])
      await hooks.callHook('kubb:diagnostic', {
        diagnostic: { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing', location: { kind: 'schema', pointer: '#/components/Pet' } },
      } as unknown as KubbHooks['kubb:diagnostic'][0])
      await generation.close()
      const events = await Array.fromAsync(generation.stream)
      return (events.find((event) => event.type === 'kubb:diagnostic')?.data as Array<{ position?: unknown }>)[0]?.position
    }

    expect(await positionFor('./specs/openapi.yaml')).toStrictEqual({ file: 'specs/openapi.yaml', line: 3, column: 3 })
    expect(await positionFor('../outside.yaml')).toBeUndefined()
  })
})
