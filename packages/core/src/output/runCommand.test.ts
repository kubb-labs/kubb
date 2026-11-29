import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it } from 'vitest'
import { Hookable } from '../hookable.ts'
import type { KubbCommandEndContext, KubbCommandStartContext, KubbHooks, KubbHookEndContext, KubbHookStartContext } from '../types.ts'
import { runCommand } from './runCommand.ts'
import { runHook } from './runHook.ts'

const node = process.execPath

describe('runCommand', () => {
  it('announces the command under kubb:command:* and then the deprecated kubb:hook:* names', async () => {
    const hooks = new Hookable<KubbHooks>()
    const events: Array<string> = []
    const starts: Array<KubbCommandStartContext> = []
    const ends: Array<KubbCommandEndContext> = []
    for (const name of ['kubb:command:start', 'kubb:hook:start', 'kubb:command:line', 'kubb:hook:line', 'kubb:command:end', 'kubb:hook:end'] as const) {
      hooks.hook(name, () => {
        events.push(name)
      })
    }
    hooks.hook('kubb:command:start', (ctx) => {
      starts.push(ctx)
    })
    hooks.hook('kubb:hook:start', (ctx) => {
      starts.push(ctx)
    })
    hooks.hook('kubb:command:end', (ctx) => {
      ends.push(ctx)
    })
    hooks.hook('kubb:hook:end', (ctx) => {
      ends.push(ctx)
    })

    const result = await runCommand({ hooks, command: node, args: ['-e', 'console.log("only")'], name: 'types' })

    expect(result).toStrictEqual({ success: true, error: null })
    expect(events).toStrictEqual(['kubb:command:start', 'kubb:hook:start', 'kubb:command:line', 'kubb:hook:line', 'kubb:command:end', 'kubb:hook:end'])
    expect(starts[1]).toStrictEqual(starts[0])
    expect(ends).toStrictEqual([
      { ...starts[0], success: true, error: null },
      { ...starts[0], success: true, error: null },
    ])
  })

  it('streams lines when only a kubb:command:line listener is attached', async () => {
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    hooks.hook('kubb:command:line', ({ line }) => {
      lines.push(line)
    })

    await runCommand({ hooks, command: node, args: ['-e', 'console.log("first")'] })

    expect(lines).toStrictEqual(['first'])
  })

  it('still emits kubb:hook:line and reports the error when a kubb:command:line listener rejects', async () => {
    const hooks = new Hookable<KubbHooks>()
    const legacy: Array<string> = []
    hooks.hook('kubb:command:line', () => {
      throw new Error('listener failed')
    })
    hooks.hook('kubb:hook:line', ({ line }) => {
      legacy.push(line)
    })

    const result = await runCommand({ hooks, command: node, args: ['-e', 'console.log("first")'] })

    expect(legacy).toStrictEqual(['first'])
    expect(result.success).toBe(false)
    expect(result.error?.message).toBe('Error in async listener for "kubb:command:line"')
  })

  it('keeps runHook as the deprecated alias of runCommand', () => {
    expect(runHook).toBe(runCommand)
  })
})

describe('runHook, the deprecated alias, with the deprecated kubb:hook:* names', () => {
  const roots: Array<string> = []
  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
  })

  it('returns success and announces the command when it exits 0', async () => {
    const hooks = new Hookable<KubbHooks>()
    const starts: Array<KubbHookStartContext> = []
    const ends: Array<KubbHookEndContext> = []
    hooks.hook('kubb:hook:start', (ctx) => {
      starts.push(ctx)
    })
    hooks.hook('kubb:hook:end', (ctx) => {
      ends.push(ctx)
    })

    const result = await runHook({ hooks, command: node, args: ['-e', 'process.exit(0)'], name: 'types' })

    expect(result).toStrictEqual({ success: true, error: null })
    expect(starts).toStrictEqual([{ id: expect.any(String), command: node, name: 'types', args: ['-e', 'process.exit(0)'] }])
    expect(ends).toStrictEqual([{ ...starts[0], success: true, error: null }])
  })

  it('returns the captured output and success=false when the command exits non-zero', async () => {
    const hooks = new Hookable<KubbHooks>()
    const ends: Array<KubbHookEndContext> = []
    hooks.hook('kubb:hook:end', (ctx) => {
      ends.push(ctx)
    })

    const result = await runHook({
      hooks,
      command: node,
      args: ['-e', 'process.stdout.write("out"); process.stderr.write("boom"); process.exit(1)'],
    })

    expect(result).toMatchObject({ success: false, stdout: 'out', stderr: 'boom' })
    expect(result.error?.message).toBe(`Hook execute failed: ${node} -e process.stdout.write("out"); process.stderr.write("boom"); process.exit(1)`)
    expect(ends[0]).toMatchObject({ success: false, stderr: 'boom' })
  })

  it('returns the spawn error promptly when the executable does not exist', async () => {
    const hooks = new Hookable<KubbHooks>()
    const started = Date.now()

    const result = await runHook({ hooks, command: 'kubb-no-such-tool-for-tests' })

    expect(result.success).toBe(false)
    expect(result.error?.message).toContain('ENOENT')
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it('returns the abort error within the grace period when the child ignores SIGTERM', async () => {
    const hooks = new Hookable<KubbHooks>()
    const controller = new AbortController()
    const started = Date.now()
    setTimeout(() => controller.abort(), 200)

    const result = await runHook({
      hooks,
      command: node,
      args: ['-e', 'process.on("SIGTERM", () => {}); setTimeout(() => {}, 10_000)'],
      signal: controller.signal,
    })

    expect(result.success).toBe(false)
    expect(result.error?.name).toBe('AbortError')
    expect(Date.now() - started).toBeLessThan(5_000)
  }, 10_000)

  it('streams each stdout and stderr line through kubb:hook:line when a listener is attached', async () => {
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    let id = ''
    hooks.hook('kubb:hook:start', (ctx) => {
      id = ctx.id ?? ''
    })
    hooks.hook('kubb:hook:line', (ctx) => {
      lines.push(`${ctx.id}:${ctx.line}`)
    })

    const result = await runHook({ hooks, command: node, args: ['-e', 'console.log("first"); console.error("second"); process.exit(1)'] })

    expect(id).not.toBe('')
    expect([...lines].sort()).toStrictEqual([`${id}:first`, `${id}:second`])
    expect(result.success).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('finds a tool that only exists in node_modules/.bin above the working directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-hook-bin-'))
    roots.push(root)
    const binDir = path.join(root, 'node_modules', '.bin')
    const cwd = path.join(root, 'sub')
    fs.mkdirSync(binDir, { recursive: true })
    fs.mkdirSync(cwd)
    fs.writeFileSync(path.join(binDir, 'kubb-local-tool-for-tests'), '#!/bin/sh\necho local\n', { mode: 0o755 })
    const hooks = new Hookable<KubbHooks>()
    const lines: Array<string> = []
    hooks.hook('kubb:hook:line', ({ line }) => {
      lines.push(line)
    })

    const result = await runHook({ hooks, command: 'kubb-local-tool-for-tests', cwd })

    expect(result).toStrictEqual({ success: true, error: null })
    expect(lines).toStrictEqual(['local'])
  })
})
