import { cli, define, parseArgs, resolveArgs } from 'gunshi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command as pairCommand } from './commands/pair/pair.ts'
import { command as startCommand } from './commands/start/start.ts'
import { command as pushCommand } from './commands/push/push.ts'
import { command as buildCommand } from './commands/builds/build.ts'
import { command, routeStudioFlags } from './index.ts'
import { toRunnerPermissions } from './commands/command-args.ts'

const runStudio = vi.hoisted(() => vi.fn((_values: unknown, action: (options: unknown) => Promise<unknown>) => action({})))
const login = vi.hoisted(() => vi.fn())
const connect = vi.hoisted(() => vi.fn())
const startWorker = vi.hoisted(() => vi.fn())
const stopWorker = vi.hoisted(() => vi.fn())
const clear = vi.hoisted(() => vi.fn(async () => true))

vi.mock('./run-studio.ts', () => ({ runStudio }))
vi.mock('./connect-project.ts', () => ({ connect, prepareConnection: vi.fn() }))
vi.mock('./pair-machine.ts', () => ({
  login,
  redeemPairing: vi.fn(),
  takePairingCode: () => undefined,
}))
vi.mock('./background.ts', () => ({ startWorker, stopWorker }))
vi.mock('./credentials.ts', () => ({
  CredentialStore: class {
    clear = clear
  },
}))

describe('routeStudioFlags', () => {
  it('routes flags without a subcommand to studio run', () => {
    expect(routeStudioFlags(['studio', '--url', 'http://localhost:3000'])).toStrictEqual(['studio', 'run', '--url', 'http://localhost:3000'])
  })

  it.each([[['studio', 'pair', '--url', 'http://localhost:3000']], [['studio', '--help']], [['generate', '--config', 'kubb.config.ts']]])(
    'leaves %j unchanged',
    (args) => {
      expect(routeStudioFlags(args)).toStrictEqual(args)
    },
  )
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

  it('offers no --token flag, since the CI API key comes from KUBB_TOKEN only', () => {
    expect(startCommand.args).not.toHaveProperty('token')
    expect(buildCommand.args).not.toHaveProperty('token')
    expect(pushCommand.args).not.toHaveProperty('token')
  })
})

describe('studio pair flags', () => {
  it('offers only the flags that pairing reads', () => {
    expect(Object.keys(pairCommand.args!).toSorted()).toStrictEqual(['logLevel', 'open', 'url'])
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
    expect(clear).not.toHaveBeenCalled()
  })

  it('clears the credentials for kubb studio unpair, with no keychain note', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await runKubb(['studio', 'unpair'])

    expect(clear).toHaveBeenCalledOnce()
    expect(login).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('keychain'))
  })

  it('says the keychain may still hold the token or the runner key when it did not answer kubb studio unpair', async () => {
    clear.mockResolvedValueOnce(false)
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await runKubb(['studio', 'unpair'])

    expect(log).toHaveBeenCalledWith(expect.stringContaining('may still hold the token or the runner key'))
  })

  it('stops the background worker through the runner that prints a failure for kubb studio stop', async () => {
    await runKubb(['studio', 'stop'])

    expect(runStudio).toHaveBeenCalledOnce()
    expect(stopWorker).toHaveBeenCalledOnce()
  })

  it.each([[['start']], [['run', '-d']]])('starts the background worker for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(startWorker).toHaveBeenCalledOnce()
    expect(connect).not.toHaveBeenCalled()
  })

  it.each([[['run']], [['start', '-a']]])('stays in the terminal for kubb studio %j', async (args) => {
    await runKubb(['studio', ...args])

    expect(connect).toHaveBeenCalledOnce()
    expect(startWorker).not.toHaveBeenCalled()
  })
})
