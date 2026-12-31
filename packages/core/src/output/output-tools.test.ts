import { x } from 'tinyexec'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { configProblem, detectTool, FORMATTER_PREFERENCE, LINTER_PREFERENCE, tokenize } from './output-tools.ts'

vi.mock('tinyexec', () => ({
  x: vi.fn(),
}))

function makeResult(exitCode: number | null): ReturnType<typeof x> {
  const output = exitCode === null ? Promise.reject(new Error('not found')) : Promise.resolve({ stdout: '', stderr: '', exitCode })
  return output as unknown as ReturnType<typeof x>
}

describe('detectTool', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('prefers the first candidate when several are available', async () => {
    vi.mocked(x).mockImplementation(() => makeResult(0))

    expect(await detectTool(['oxfmt', 'biome', 'prettier'])).toBe('oxfmt')
  })

  it('skips missing candidates and returns the first available one', async () => {
    vi.mocked(x).mockImplementation((command: string) => {
      return makeResult(command === 'biome' ? 0 : 1)
    })

    expect(await detectTool(['oxfmt', 'biome', 'prettier'])).toBe('biome')
  })

  it('returns undefined when no candidate is available', async () => {
    vi.mocked(x).mockImplementation(() => makeResult(null))

    expect(await detectTool(['oxlint', 'biome', 'eslint'])).toBeUndefined()
  })

  it('probes from the given working directory', async () => {
    vi.mocked(x).mockImplementation(() => makeResult(0))

    await detectTool(['oxfmt'], '/repo/app')

    expect(x).toHaveBeenCalledWith('oxfmt', ['--version'], { throwOnError: false, nodeOptions: { cwd: '/repo/app', stdio: 'ignore' } })
  })
})

describe('bun', () => {
  it('is a known tool that `auto` never picks', () => {
    expect(configProblem({ output: { path: './src/gen', format: 'bun', lint: 'bun' } })).toBeUndefined()
    expect(FORMATTER_PREFERENCE).not.toContain('bun')
    expect(LINTER_PREFERENCE).not.toContain('bun')
  })
})

describe('tokenize', () => {
  it('keeps a single-quoted argument together', () => {
    expect(tokenize("echo 'hello world'")).toStrictEqual(['echo', 'hello world'])
  })

  it.each([
    ['joins a flag and its quoted value', 'prettier --config="my config.json" .', ['prettier', '--config=my config.json', '.']],
    ['keeps an empty quoted argument', 'node -e ""', ['node', '-e', '']],
    ['keeps backslashes in a Windows path', 'C:\\tools\\bin.exe \\\\server\\share', ['C:\\tools\\bin.exe', '\\\\server\\share']],
  ])('%s', (_name, command, expected) => {
    expect(tokenize(command)).toStrictEqual(expected)
  })
})
