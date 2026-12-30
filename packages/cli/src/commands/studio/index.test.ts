import { cli, define, parseArgs, resolveArgs } from 'gunshi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command as startCommand } from './start.ts'
import { command as pushCommand } from './push.ts'
import { command as buildCommand } from './build.ts'
import { command, routeStudioFlags } from './index.ts'
import { toFlag, toRunnerPermissions } from '../shared.ts'

const runStudio = vi.hoisted(() => vi.fn((_values: unknown, action: (options: unknown) => Promise<unknown>) => action({})))
const login = vi.hoisted(() => vi.fn())
const connect = vi.hoisted(() => vi.fn())
const startWorker = vi.hoisted(() => vi.fn())
const stopWorker = vi.hoisted(() => vi.fn())
const clearCredentials = vi.hoisted(() => vi.fn())

vi.mock('../../runners/studio/run.ts', () => ({
  runStudio,
  login,
  connect,
  prepareConnection: vi.fn(),
  redeemPairing: vi.fn(),
  takePairingCode: () => undefined,
}))
vi.mock('../../runners/studio/background.ts', () => ({ startWorker, stopWorker }))
vi.mock('../../runners/studio/credentials.ts', () => ({ clearCredentials }))

describe('routeStudioFlags', () => {
  it.each([
    [
      ['studio', '--url', 'http://localhost:3000'],
      ['studio', 'run', '--url', 'http://localhost:3000'],
    ],
    [
      ['studio', '--open', '--config', './kubb.config.ts'],
      ['studio', 'run', '--open', '--config', './kubb.config.ts'],
    ],
  ])('routes %j to studio run', (args, expected) => {
    expect(routeStudioFlags(args)).toStrictEqual(expected)
  })

  it.each([
    [['studio']],
    [['studio', 'pair', '--url', 'http://localhost:3000']],
    [['studio', '--help']],
    [['studio', '-h']],
    [['generate', '--config', 'kubb.config.ts']],
  ])('leaves %j unchanged', (args) => {
    expect(routeStudioFlags(args)).toStrictEqual(args)
  })
})

describe('studio start flags', () => {
  const parse = (args: Array<string>) => resolveArgs(startCommand.args!, parseArgs(args), { toKebab: true }).values

  it('parses the new flag names onto the runner permissions', () => {
    const values = parse(['--allow-read-input', '--allow-add', '--allow-input-edit', '--no-open', '--url', 'https://kubb.studio'])
    expect(values).toMatchObject({ allowReadInput: true, allowAdd: true, allowInputEdit: true, open: false, attach: false, url: 'https://kubb.studio' })
    expect(toRunnerPermissions(values)).toStrictEqual({
      allowRead: false,
      allowReadInput: true,
      allowWrite: false,
      allowConfigEdit: false,
      allowAdd: true,
      allowUpdate: false,
      allowRemove: false,
      allowInputEdit: true,
      allowExec: false,
    })
  })

  it('names the flag for a refused permission', () => {
    expect(['allowAdd', 'allowInputEdit', 'allowReadInput', 'allowConfigEdit'].map(toFlag)).toStrictEqual([
      '--allow-add',
      '--allow-input-edit',
      '--allow-read-input',
      '--allow-config-edit',
    ])
  })

  it('reads -a as --attach', () => {
    expect(resolveArgs(startCommand.args!, parseArgs(['-a']), { toKebab: true }).values).toMatchObject({ attach: true })
  })

  it('offers no --token flag, since the CI API key comes from KUBB_TOKEN only', () => {
    expect(startCommand.args).not.toHaveProperty('token')
    expect(buildCommand.args).not.toHaveProperty('token')
    expect(pushCommand.args).not.toHaveProperty('token')
  })
})

describe('studio subcommands', () => {
  const root = define({ name: 'kubb', run: () => {} })
  const runKubb = (args: Array<string>) => cli(args, root, { name: 'kubb', subCommands: { studio: command } })

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })

  it('runs the pairing for kubb studio pair', async () => {
    await runKubb(['studio', 'pair'])

    expect(login).toHaveBeenCalledOnce()
    expect(clearCredentials).not.toHaveBeenCalled()
  })

  it('clears the credentials for kubb studio unpair', async () => {
    await runKubb(['studio', 'unpair'])

    expect(clearCredentials).toHaveBeenCalledOnce()
    expect(login).not.toHaveBeenCalled()
  })

  it('stops the background worker through the runner that prints a failure for kubb studio stop', async () => {
    await runKubb(['studio', 'stop'])

    expect(runStudio).toHaveBeenCalledOnce()
    expect(stopWorker).toHaveBeenCalledOnce()
  })

  it.each([[['start']], [['run', '--detach']], [['run', '-d']]])('starts the background worker for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(startWorker).toHaveBeenCalledOnce()
    expect(connect).not.toHaveBeenCalled()
  })

  it.each([[['run']], [['start', '--attach']], [['start', '-a']]])('stays in the terminal for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(connect).toHaveBeenCalledOnce()
    expect(startWorker).not.toHaveBeenCalled()
  })

  it('lists start, run, stop, pair and unpair in the help', async () => {
    const usage = await runKubb(['studio', '--help'])

    expect(usage).toMatch(/^\s+start <OPTIONS>\s+Connect this project/m)
    expect(usage).toMatch(/^\s+run <OPTIONS>\s+Connect this project to Kubb Studio in this terminal/m)
    expect(usage).toMatch(/^\s+stop <OPTIONS>\s+Stop this project/m)
    expect(usage).toMatch(/^\s+pair <OPTIONS>\s+Pair this machine/m)
    expect(usage).toMatch(/^\s+unpair <OPTIONS>\s+Forget the stored/m)
    expect(usage).not.toMatch(/^\s+(connect|login|logout)\b/m)
  })

  it.each([['connect'], ['login'], ['logout']])('no longer runs the removed kubb studio %s', async (name) => {
    await runKubb(['studio', name]).catch(() => {})

    expect(connect).not.toHaveBeenCalled()
    expect(login).not.toHaveBeenCalled()
    expect(clearCredentials).not.toHaveBeenCalled()
  })
})
