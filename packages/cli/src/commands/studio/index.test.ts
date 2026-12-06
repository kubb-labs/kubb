import { cli, define, parseArgs, resolveArgs } from 'gunshi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command as connectCommand } from './connect.ts'
import { command as snapshotCommand } from './snapshot.ts'
import { command, routeStudioFlags } from './index.ts'

const runStudio = vi.hoisted(() => vi.fn((_values: unknown, action: (options: unknown) => Promise<unknown>) => action({})))
const login = vi.hoisted(() => vi.fn())
const clearCredentials = vi.hoisted(() => vi.fn())

vi.mock('../../runners/studio/run.ts', () => ({ runStudio, login, redeemPairing: vi.fn(), takePairingCode: () => undefined }))
vi.mock('../../runners/studio/background.ts', () => ({ stopWorker: vi.fn() }))
vi.mock('../../runners/studio/credentials.ts', () => ({ clearCredentials }))

describe('routeStudioFlags', () => {
  it.each([
    [
      ['studio', '--url', 'http://localhost:3000'],
      ['studio', 'connect', '--url', 'http://localhost:3000'],
    ],
    [
      ['studio', '--open', '--config', './kubb.config.ts'],
      ['studio', 'connect', '--open', '--config', './kubb.config.ts'],
    ],
  ])('routes %j to studio connect', (args, expected) => {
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

describe('studio connect flags', () => {
  it('parses the command kubb_pair_agent hands out: no exec, no browser', () => {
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
    const { values } = resolveArgs(connectCommand.args!, tokens, { toKebab: true })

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
      url: 'https://kubb.studio',
    })
  })

  it('offers --token on snapshot only, the one command that reads the CI API key', () => {
    expect(connectCommand.args).not.toHaveProperty('token')
    expect(snapshotCommand.args).toHaveProperty('token')
  })
})

describe('studio pair and unpair', () => {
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

  it('lists pair and unpair in the help, but not login and logout', async () => {
    const usage = await runKubb(['studio', '--help'])

    expect(usage).toMatch(/^\s+pair <OPTIONS>\s+Pair this machine/m)
    expect(usage).toMatch(/^\s+unpair <OPTIONS>\s+Forget the stored/m)
    expect(usage).not.toMatch(/\blog(in|out)\b/)
  })
})
