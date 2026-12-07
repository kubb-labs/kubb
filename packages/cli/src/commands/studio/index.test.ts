import { cli, define, parseArgs, resolveArgs } from 'gunshi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command as startCommand } from './start.ts'
import { command as snapshotCommand } from './snapshot.ts'
import { command, routeStudioFlags } from './index.ts'

const runStudio = vi.hoisted(() => vi.fn((_values: unknown, action: (options: unknown) => Promise<unknown>) => action({})))
const login = vi.hoisted(() => vi.fn())
const connect = vi.hoisted(() => vi.fn())
const startWorker = vi.hoisted(() => vi.fn())
const clearCredentials = vi.hoisted(() => vi.fn())

vi.mock('../../runners/studio/run.ts', () => ({
  runStudio,
  login,
  connect,
  prepareConnection: vi.fn(),
  redeemPairing: vi.fn(),
  takePairingCode: () => undefined,
}))
vi.mock('../../runners/studio/background.ts', () => ({ startWorker, stopWorker: vi.fn() }))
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
  it('parses the command kubb_pair_runner hands out: no exec, no browser', () => {
    const tokens = parseArgs([
      '--allow-write',
      '--allow-read',
      '--allow-read-ast',
      '--allow-config-edit',
      '--allow-install',
      '--allow-remove',
      '--allow-update',
      '--allow-save-input',
      '--no-open',
      '--url',
      'https://kubb.studio',
    ])
    const { values } = resolveArgs(startCommand.args!, tokens, { toKebab: true })

    expect(values).toMatchObject({
      allowWrite: true,
      allowRead: true,
      allowReadAst: true,
      allowConfigEdit: true,
      allowInstall: true,
      allowRemove: true,
      allowUpdate: true,
      allowSaveInput: true,
      allowExec: false,
      open: false,
      attach: false,
      url: 'https://kubb.studio',
    })
  })

  it('reads -a as --attach', () => {
    expect(resolveArgs(startCommand.args!, parseArgs(['-a']), { toKebab: true }).values).toMatchObject({ attach: true })
  })

  it('offers --token on snapshot only, the one command that reads the CI API key', () => {
    expect(startCommand.args).not.toHaveProperty('token')
    expect(snapshotCommand.args).toHaveProperty('token')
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

  it.each([['pair'], ['login']])('runs the pairing for kubb studio %s', async (name) => {
    await runKubb(['studio', name])

    expect(login).toHaveBeenCalledOnce()
    expect(clearCredentials).not.toHaveBeenCalled()
  })

  it.each([['unpair'], ['logout']])('clears the credentials for kubb studio %s', async (name) => {
    await runKubb(['studio', name])

    expect(clearCredentials).toHaveBeenCalledOnce()
    expect(login).not.toHaveBeenCalled()
  })

  it.each([[['start']], [['run', '--detach']], [['run', '-d']]])('starts the background worker for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(startWorker).toHaveBeenCalledOnce()
    expect(connect).not.toHaveBeenCalled()
  })

  it.each([[['run']], [['start', '--attach']], [['start', '-a']], [['connect']]])('stays in the terminal for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(connect).toHaveBeenCalledOnce()
    expect(startWorker).not.toHaveBeenCalled()
  })

  it('lists start, run, stop, pair and unpair in the help, but not connect, login and logout', async () => {
    const usage = await runKubb(['studio', '--help'])

    expect(usage).toMatch(/^\s+start <OPTIONS>\s+Connect this project/m)
    expect(usage).toMatch(/^\s+run <OPTIONS>\s+Connect this project to Kubb Studio in this terminal/m)
    expect(usage).toMatch(/^\s+stop <OPTIONS>\s+Stop this project/m)
    expect(usage).toMatch(/^\s+pair <OPTIONS>\s+Pair this machine/m)
    expect(usage).toMatch(/^\s+unpair <OPTIONS>\s+Forget the stored/m)
    expect(usage).not.toMatch(/^\s+(connect|login|logout)\b/m)
  })
})
