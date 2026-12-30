import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockedAdapter } from '../mocks.ts'
import { Hookable } from '../hookable.ts'
import type { KubbEvent } from '../kubbEvents.ts'
import { createRun } from '../run.ts'
import type { Config, KubbHooks } from '../types.ts'
import { runOutputPasses, type RunOutputPassesOptions } from './runOutputPasses.ts'

const node = process.execPath
const roots: Array<string> = []

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

function makeConfig(output: Partial<Config['output']>): Config {
  return {
    root: process.cwd(),
    input: './petStore.yaml',
    output: { path: './gen', ...output },
    adapter: createMockedAdapter(),
    plugins: [],
  }
}

type PassOptions = Omit<RunOutputPassesOptions, 'hooks'>

/**
 * Runs the passes and returns their diagnostics with what the events of the run said.
 */
async function runPasses({ run = createRun(), ...options }: PassOptions) {
  const diagnostics = await runOutputPasses({ ...options, hooks: new Hookable<KubbHooks>(), run })
  run.close()

  return { diagnostics, ...summarize(await Array.fromAsync(run.events)) }
}

function summarize(events: Array<KubbEvent>) {
  return {
    steps: events.flatMap(({ type, data }) => (type === 'kubb:step:start' || type === 'kubb:step:end' ? [`${type} ${data.step}`] : [])),
    commands: events.flatMap(({ type, data }) => (type === 'kubb:action:start' ? [{ command: data.command, name: data.name }] : [])),
    successes: events.flatMap(({ type, data }) => (type === 'kubb:message' && data.level === 'success' ? [data.message] : [])),
    codes: events.flatMap(({ type, data }) => (type === 'kubb:diagnostic' ? [data.code] : [])),
  }
}

describe('runOutputPasses', () => {
  it('returns no diagnostics and sends nothing when no pass is configured', async () => {
    const { diagnostics, ...seen } = await runPasses({ config: makeConfig({}), outputPath: '/nowhere' })

    expect(diagnostics).toStrictEqual([])
    expect(seen.steps).toStrictEqual([])
  })

  it('runs postGenerate commands in order with their step names', async () => {
    const config = makeConfig({ postGenerate: [`"${node}" -e "process.exit(0)"`, { name: 'types', command: `"${node}" -e "process.exit(0)"` }] })

    const { diagnostics, ...seen } = await runPasses({ config, outputPath: '/nowhere' })

    expect(diagnostics).toStrictEqual([])
    expect(seen.steps).toStrictEqual(['kubb:step:start commands', 'kubb:step:end commands'])
    expect(seen.commands).toStrictEqual([
      { command: node, name: undefined },
      { command: node, name: 'types' },
    ])
    expect(seen.successes).toHaveLength(2)
    expect(seen.successes[1]).toContain('types')
  })

  it('still ends the commands step when the run is canceled between commands', async () => {
    const run = createRun()
    const config = makeConfig({ postGenerate: [`"${node}" -e "process.exit(0)"`, `"${node}" -e "process.exit(0)"`] })
    const reading = (async () => {
      const events: Array<KubbEvent> = []
      for await (const event of run.events) {
        events.push(event)
        if (event.type === 'kubb:action:end') run.cancel()
      }
      return summarize(events)
    })()

    await expect(runPasses({ config, outputPath: '/nowhere', run, signal: run.signal })).rejects.toThrow('aborted')
    run.close()

    const { steps, commands } = await reading
    expect(steps).toStrictEqual(['kubb:step:start commands', 'kubb:step:end commands'])
    expect(commands).toHaveLength(1)
  })

  it('reports a failing postGenerate command as a coded diagnostic and keeps going', async () => {
    const config = makeConfig({ postGenerate: [`"${node}" -e "process.exit(1)"`, { name: 'after', command: `"${node}" -e "process.exit(0)"` }] })

    const { diagnostics, ...seen } = await runPasses({ config, outputPath: '/nowhere' })

    expect(diagnostics).toHaveLength(1)
    expect(diagnostics[0]).toMatchObject({ code: 'KUBB_POST_GENERATE_FAILED', severity: 'error', location: { kind: 'config' } })
    expect(diagnostics[0]?.message).toContain('Post-generate command failed')
    expect(seen.codes).toStrictEqual(['KUBB_POST_GENERATE_FAILED'])
    expect(seen.commands.map(({ name }) => name)).toStrictEqual([undefined, 'after'])
  })

  it('announces the format pass but runs no tool when the output directory does not exist', async () => {
    const { diagnostics, ...seen } = await runPasses({ config: makeConfig({ format: 'oxfmt' }), outputPath: path.join(os.tmpdir(), 'kubb-missing-output') })

    expect(diagnostics).toStrictEqual([])
    expect(seen.steps).toStrictEqual(['kubb:step:start format', 'kubb:step:end format'])
    expect(seen.commands).toStrictEqual([])
  })

  it('formats the output directory with the configured formatter', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-output-'))
    roots.push(root)
    const outputPath = path.join(root, 'gen')
    fs.mkdirSync(outputPath)
    fs.writeFileSync(path.join(outputPath, 'pet.ts'), 'export const pet   =   {  id:1  }\n')

    const { diagnostics, ...seen } = await runPasses({ config: makeConfig({ format: 'oxfmt' }), outputPath })

    expect(diagnostics).toStrictEqual([])
    expect(seen.commands.map(({ command }) => command)).toStrictEqual(['oxfmt'])
    expect(seen.successes).toHaveLength(1)
    expect(seen.successes[0]).toContain('Formatting')
    expect(fs.readFileSync(path.join(outputPath, 'pet.ts'), 'utf8')).toBe('export const pet = { id: 1 }\n')
  })

  it('also formats shared.path when it sits outside the output directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-output-'))
    roots.push(root)
    for (const dir of ['animals', 'common']) {
      fs.mkdirSync(path.join(root, 'gen', dir), { recursive: true })
      fs.writeFileSync(path.join(root, 'gen', dir, 'name.ts'), 'export const name   =   1\n')
    }
    const config = { ...makeConfig({ format: 'oxfmt', path: './gen/animals' }), shared: { path: './gen/common' }, root }

    const { diagnostics } = await runPasses({ config, outputPath: path.join(root, 'gen', 'animals') })

    const [animals, common] = ['animals', 'common'].map((dir) => fs.readFileSync(path.join(root, 'gen', dir, 'name.ts'), 'utf8'))
    expect(diagnostics).toStrictEqual([])
    expect(animals).not.toContain('   ')
    expect(common).toBe(animals)
  })

  it('formats shared.path once when it contains the output directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kubb-output-'))
    roots.push(root)
    fs.mkdirSync(path.join(root, 'gen', 'animals'), { recursive: true })
    fs.writeFileSync(path.join(root, 'gen', 'animals', 'name.ts'), 'export const name   =   1\n')
    const config = { ...makeConfig({ format: 'oxfmt', path: './gen/animals' }), shared: { path: './gen' }, root }

    const { diagnostics, ...seen } = await runPasses({ config, outputPath: path.join(root, 'gen', 'animals') })

    expect(diagnostics).toStrictEqual([])
    expect(seen.successes).toHaveLength(1)
    expect(seen.successes[0]).not.toContain('animals')
  })
})
