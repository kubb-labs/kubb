import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it } from 'vitest'
import type { KubbEvent } from '../generate/events.ts'
import { createRun, getEventSource } from '../generate/create-run.ts'
import { type CommandResult, runCommand, type RunCommandOptions } from './run-command.ts'

const node = process.execPath

async function execute(options: Omit<RunCommandOptions, 'run'>): Promise<{ result: CommandResult; events: Array<KubbEvent> }> {
  const run = createRun()
  const result = await runCommand({ run, ...options })
  run.close()

  return { result, events: await Array.fromAsync(run.events) }
}

function isOutput(event: KubbEvent): event is KubbEvent & { type: 'kubb:action:output' } {
  return event.type === 'kubb:action:output'
}

describe('runCommand', () => {
  const roots: Array<string> = []
  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
  })

  it('sends the start, each line, and the end of a command under one id', async () => {
    const command = { command: node, name: 'types', step: 'commands' }
    const args = ['-e', 'console.log("only")']

    const { result, events } = await execute({ ...command, args })

    const id = expect.any(String)
    expect(result).toStrictEqual({ success: true, error: null })
    expect(events.map(({ type, data }) => ({ type, data }))).toStrictEqual([
      { type: 'kubb:action:start', data: { kind: 'command', id, ...command, args } },
      { type: 'kubb:action:output', data: { id, line: 'only' } },
      { type: 'kubb:action:done', data: { kind: 'command', id, ...command, status: 'success', duration: expect.any(Number) } },
    ])
    expect(new Set(events.map(({ data }) => 'id' in data && data.id)).size).toBe(1)
  })

  it('sends each output line and returns the captured output and success=false when the command exits non-zero', async () => {
    const { result, events } = await execute({
      command: node,
      args: ['-e', 'process.stdout.write("out"); process.stderr.write("boom"); process.exit(1)'],
    })

    const end = events.at(-1)
    expect(result).toMatchObject({ success: false, stdout: 'out', stderr: 'boom', exitCode: 1 })
    expect(
      events
        .filter(isOutput)
        .map(({ data }) => data.line)
        .toSorted(),
    ).toStrictEqual(['boom', 'out'])
    expect(result.error?.message).toBe(`\`${node} -e process.stdout.write("out"); process.stderr.write("boom"); process.exit(1)\` exited with code 1`)
    expect(end?.type === 'kubb:action:done' && getEventSource(end)).toMatchObject({ command: node, success: false, stderr: 'boom' })
    const lines = events.filter(isOutput).map(({ data }) => data.line)
    expect(lines.toSorted()).toStrictEqual(['boom', 'out'])
  })

  it('returns the spawn error promptly when the executable does not exist', async () => {
    const started = Date.now()

    const { result } = await execute({ command: 'kubb-no-such-tool-for-tests' })

    expect(result.success).toBe(false)
    expect(result.error?.message).toContain('ENOENT')
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it('returns the error and ends the command when Node.js refuses to spawn it', async () => {
    // Node.js throws for the null byte, as it does for every command under `--permission` without `--allow-child-process`.
    const { result, events } = await execute({ command: 'kubb\0tool' })

    expect(result).toMatchObject({ success: false, error: { code: 'ERR_INVALID_ARG_VALUE' } })
    expect(events.at(-1)).toMatchObject({ type: 'kubb:action:done', data: { status: 'failed' } })
  })

  it('returns the abort error within the grace period when the child ignores SIGTERM', async () => {
    const controller = new AbortController()
    const started = Date.now()
    setTimeout(() => controller.abort(), 200)

    const { result } = await execute({
      command: node,
      args: ['-e', 'process.on("SIGTERM", () => {}); setTimeout(() => {}, 10_000)'],
      signal: controller.signal,
    })

    expect(result.success).toBe(false)
    expect(result.error?.name).toBe('AbortError')
    expect(Date.now() - started).toBeLessThan(5_000)
  }, 10_000)

  it('sends every line of a command that prints more than a run queues', async () => {
    const run = createRun()
    const lines: Array<string> = []
    const reading = (async () => {
      for await (const event of run.events) {
        if (isOutput(event)) lines.push(event.data.line)
        // A reader that draws a line takes longer than the command does to print one.
        for (let turn = 0; turn < 20; turn++) await Promise.resolve()
      }
    })()

    await runCommand({ run, command: node, args: ['-e', 'for (let line = 0; line < 5000; line++) console.log(line)'] })
    run.close()
    await reading

    expect(lines).toStrictEqual(Array.from({ length: 5000 }, (_, line) => String(line)))
  })

  it.skipIf(process.platform === 'win32')('finds a tool that only exists in node_modules/.bin above the working directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-hook-bin-'))
    roots.push(root)
    const binDir = path.join(root, 'node_modules', '.bin')
    const cwd = path.join(root, 'sub')
    fs.mkdirSync(binDir, { recursive: true })
    fs.mkdirSync(cwd)
    fs.writeFileSync(path.join(binDir, 'kubb-local-tool-for-tests'), '#!/bin/sh\necho local\n', { mode: 0o755 })

    const { result, events } = await execute({ command: 'kubb-local-tool-for-tests', cwd })

    expect(result).toStrictEqual({ success: true, error: null })
    expect(events.filter(isOutput).map(({ data }) => data.line)).toStrictEqual(['local'])
  })
})
