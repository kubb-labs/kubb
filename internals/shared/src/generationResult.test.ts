import { type Config, createRun, type Diagnostic, Diagnostics, type KubbEvent, type Run } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { createResultRecorder } from './generationResult.ts'
import type { GenerationResult } from './summary/result.ts'

const config = { name: 'pets', plugins: [] } as unknown as Config
const problem: Diagnostic = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' }

/** Sends the events of one config, with `during` in between its start and its result. */
async function sendConfig({ run, during = () => {} }: { run: Run; during?: () => void | Promise<void> }): Promise<void> {
  run.emit({ type: 'kubb:start', data: { command: 'generate', name: 'pets', plugins: 0 } }, config)
  await during()
  run.emit({ type: 'kubb:result', data: { duration: 5, status: 'failed', fileCount: 3, failedPlugins: 0, errors: 1, warnings: 0 } })
}

async function record(events: Iterable<KubbEvent> | AsyncIterable<KubbEvent>): Promise<Array<GenerationResult>> {
  const recorder = createResultRecorder()
  const results: Array<GenerationResult> = []
  for await (const event of events) {
    const result = recorder.push(event)
    if (result) results.push(result)
  }

  return results
}

describe('createResultRecorder', () => {
  it('returns one result per config, with the problems, plugin timings and file counts of that config', async () => {
    const run = createRun()
    const crash = new Error('plugin crashed')
    await sendConfig({
      run,
      during: async () => {
        Diagnostics.emit(run, problem)
        Diagnostics.emit(run, crash)
        run.emit({ type: 'kubb:action:end', data: { kind: 'plugin', id: 'plugin:ts', step: 'plugins', name: 'plugin-ts', duration: 12, success: true } })
        run.emit({ type: 'kubb:step:end', data: { step: 'files', total: 3, unchanged: 2 } })
      },
    })
    await sendConfig({ run })
    run.close()

    const results = await record(run.events)

    expect(results).toStrictEqual([
      {
        config,
        status: 'failed',
        filesCreated: 3,
        filesUnchanged: 2,
        hrStart: [expect.any(Number), expect.any(Number)],
        diagnostics: [problem, Diagnostics.from(crash), Diagnostics.performance({ plugin: 'plugin-ts', duration: 12 })],
      },
      { config, status: 'failed', filesCreated: 3, filesUnchanged: 0, hrStart: [expect.any(Number), expect.any(Number)], diagnostics: [] },
    ])
    expect(results[0]?.diagnostics[0]).toBe(problem)
  })

  it('times a config by its result when the events are read late', async () => {
    const run = createRun()
    run.emit({ type: 'kubb:start', data: { command: 'generate' } }, config)
    run.emit({ type: 'kubb:result', data: { duration: 60_000, status: 'success' } })
    run.close()
    const [result] = await record(run.events)

    expect(process.hrtime(result?.hrStart)[0]).toBe(60)
  })

  it('returns nothing for events of another process, which carry no config', async () => {
    const run = createRun()
    await sendConfig({ run })
    run.close()
    const events: Array<KubbEvent> = JSON.parse(JSON.stringify(await Array.fromAsync(run.events)))

    expect(await record(events)).toStrictEqual([])
  })
})
