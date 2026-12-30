import { type Config, createRun, type Diagnostic, type KubbEvent } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { toGenerationResult } from './generationResult.ts'

const config = { name: 'pets', plugins: [] } as unknown as Config
const problem: Diagnostic = { code: 'KUBB_REF_NOT_FOUND', severity: 'error', message: 'missing Pet' }

async function sendConfig(): Promise<Array<KubbEvent>> {
  const run = createRun()
  run.emit({ type: 'kubb:run:start', data: { command: 'generate', name: 'pets', plugins: 0 } }, config)
  run.emit({ type: 'kubb:run:done', data: { duration: 5, status: 'failed', fileCount: 3, errors: 1, failedPlugins: 0 } }, { config, diagnostics: [problem] })
  run.close()

  return Array.fromAsync(run.events)
}

describe('toGenerationResult', () => {
  it('returns the config, diagnostics, time and file count of a result, and nothing for another event', async () => {
    const results = (await sendConfig()).map(toGenerationResult)

    expect(results).toStrictEqual([undefined, { config, diagnostics: [problem], duration: 5, filesCreated: 3, status: 'failed' }])
  })

  it('returns nothing for a result of another process, which carries no config', async () => {
    const events: Array<KubbEvent> = JSON.parse(JSON.stringify(await sendConfig()))

    expect(events.map(toGenerationResult)).toStrictEqual([undefined, undefined])
  })
})
