import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PushOptions } from './push.ts'

vi.mock('../../config.ts', () => ({
  loadConfigs: vi.fn().mockResolvedValue({
    configPath: '/project/kubb.config.ts',
    configs: [
      { name: 'pets', root: '/project', input: './specs/pets.yaml' },
      { name: 'remote', root: '/project', input: 'https://example.com/openapi.json' },
    ],
  }),
}))
vi.mock('@internals/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@internals/utils')>()),
  read: vi.fn(),
}))
vi.mock('@kubb/studio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@kubb/studio')>()),
  pushInput: vi.fn(),
}))

const { read } = await import('@internals/utils')
const { pushInput } = await import('@kubb/studio')
const { push } = await import('./push.ts')
const { withCommandRun } = await import('../../ui/commandRun.ts')

const SPEC = 'openapi: 3.0.3\n'

function baseOptions(overrides: Partial<PushOptions> = {}): PushOptions {
  return { studioUrl: 'http://localhost:3000', input: './openapi.yaml', runner: 'runner-1', ...overrides }
}

function printedJson() {
  return JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as Record<string, unknown>
}

beforeEach(() => {
  vi.mocked(read).mockResolvedValue(SPEC)
  vi.mocked(pushInput).mockResolvedValue({ id: 'run-1', status: 'running', runner: { id: 'runner-1', slug: 'petstore', type: 'user' } })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.KUBB_TOKEN = 'api-token'
})

afterEach(() => {
  delete process.env.KUBB_TOKEN
  delete process.env.KUBB_RUNNER_ID
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('push', () => {
  it('pushes the content of the spec file to the runner with the API key', async () => {
    await push(baseOptions({ entry: 'pets' }))

    expect(vi.mocked(read)).toHaveBeenCalledWith('./openapi.yaml')
    expect(vi.mocked(pushInput)).toHaveBeenCalledWith({
      studioUrl: 'http://localhost:3000',
      apiKey: 'api-token',
      runner: 'runner-1',
      input: SPEC,
      entry: 'pets',
    })
  })

  it('reads the runner from KUBB_RUNNER_ID and a numeric --entry as an index', async () => {
    process.env.KUBB_RUNNER_ID = 'runner-2'

    await push(baseOptions({ runner: undefined, entry: '1' }))

    expect(vi.mocked(pushInput)).toHaveBeenCalledWith(expect.objectContaining({ runner: 'runner-2', entry: 1 }))
  })

  it('pushes the input of the Kubb config when no spec path is given', async () => {
    await push(baseOptions({ input: undefined }))

    expect(vi.mocked(read)).toHaveBeenCalledWith('/project/specs/pets.yaml')
    expect(vi.mocked(pushInput)).toHaveBeenCalledWith(expect.objectContaining({ input: SPEC }))
  })

  it('refuses a Kubb config input that is not a local file and asks for the path', async () => {
    await expect(push(baseOptions({ input: undefined, entry: 'remote' }))).rejects.toThrow('The `input` of the Kubb config is not a local file.')
    expect(vi.mocked(pushInput)).not.toHaveBeenCalled()
  })

  it('prints one JSON line with the run and the runner page', async () => {
    vi.mocked(pushInput).mockResolvedValue({ id: 'run-1', status: 'queued', queuePosition: 2, runner: { id: 'runner-1', slug: 'petstore' } })

    await push(baseOptions({ json: true }))

    expect(vi.mocked(console.log)).toHaveBeenCalledOnce()
    expect(printedJson()).toStrictEqual({ id: 'run-1', status: 'queued', queuePosition: 2, runnerUrl: 'http://localhost:3000/runners/petstore' })
  })

  it.each([
    ['KUBB_TOKEN is not set', () => delete process.env.KUBB_TOKEN, {}, 'An organization API key is required. Set KUBB_TOKEN.'],
    ['no runner is named', () => {}, { runner: undefined }, 'A runner is required. Pass --runner or set KUBB_RUNNER_ID.'],
    ['the spec file cannot be read', () => vi.mocked(read).mockRejectedValue(new Error('ENOENT')), {}, 'Could not read the spec at ./openapi.yaml'],
  ])('fails before it reaches Studio when %s', async (_name, arrange, overrides, message) => {
    arrange()

    await expect(push(baseOptions(overrides))).rejects.toThrow(message)
    expect(vi.mocked(pushInput)).not.toHaveBeenCalled()
  })

  it('prints the failure as one JSON line when a --json run fails, then fails', async () => {
    vi.mocked(pushInput).mockRejectedValue(new Error('Kubb Studio refused the push (status 409): Saving the input is not allowed.'))

    await expect(push(baseOptions({ json: true }))).rejects.toThrow('status 409')

    expect(printedJson()).toMatchObject({ status: 'failed', diagnostics: [{ message: expect.stringContaining('status 409') }] })
  })

  it('sends the push and its result as events', async () => {
    const run = await withCommandRun({ command: 'studio:push' }, async (current) => {
      await push(baseOptions())

      return current
    })

    expect(run.events.at(-1)?.data).toMatchObject({ status: 'success', label: 'Pushed', details: ['View http://localhost:3000/runners/petstore'] })
  })

  it('sends a failed push as an error message without terminal codes', async () => {
    vi.mocked(pushInput).mockRejectedValue(new Error('\u001B[31mKubb Studio refused the push\u001B[39m'))

    const run = await withCommandRun({ command: 'studio:push' }, async (current) => {
      await expect(push(baseOptions())).rejects.toThrow('refused')

      return current
    })

    expect(run.events.slice(-2).map(({ type, data }) => [type, data])).toStrictEqual([
      ['kubb:message', { level: 'error', message: 'Kubb Studio refused the push' }],
      ['kubb:result', { status: 'failed', label: 'Push failed', duration: expect.any(Number) }],
    ])
  })
})
