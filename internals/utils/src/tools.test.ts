import { x } from 'tinyexec'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { detectTool, tokenize } from './tools.ts'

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

  it('returns null when no candidate is available', async () => {
    vi.mocked(x).mockImplementation(() => makeResult(null))

    expect(await detectTool(['oxlint', 'biome', 'eslint'])).toBeNull()
  })

  it('probes from the given working directory', async () => {
    vi.mocked(x).mockImplementation(() => makeResult(0))

    await detectTool(['oxfmt'], '/repo/app')

    expect(x).toHaveBeenCalledWith('oxfmt', ['--version'], { throwOnError: false, nodeOptions: { cwd: '/repo/app', stdio: 'ignore' } })
  })
})

describe('tokenize', () => {
  it('splits on whitespace', () => {
    expect(tokenize('oxlint --fix ./src')).toStrictEqual(['oxlint', '--fix', './src'])
  })

  it('keeps a double-quoted argument together and strips the quotes', () => {
    expect(tokenize('git commit -m "initial commit"')).toStrictEqual(['git', 'commit', '-m', 'initial commit'])
  })

  it('keeps a single-quoted argument together', () => {
    expect(tokenize("echo 'hello world'")).toStrictEqual(['echo', 'hello world'])
  })

  it.each([
    ['joins a flag and its quoted value', 'prettier --config="my config.json" .', ['prettier', '--config=my config.json', '.']],
    ['joins quoted and unquoted fragments', `a"b c"'d e'f`, ['ab cd ef']],
    ['keeps an empty quoted argument', 'node -e ""', ['node', '-e', '']],
    ['reads an escaped quote inside double quotes', 'echo "say \\"hi\\""', ['echo', 'say "hi"']],
    ['reads an escaped space outside quotes', 'cat my\\ file.txt', ['cat', 'my file.txt']],
    ['keeps backslashes in a Windows path', 'C:\\tools\\bin.exe \\\\server\\share', ['C:\\tools\\bin.exe', '\\\\server\\share']],
    ['gives shell operators no meaning', 'a && b | c', ['a', '&&', 'b', '|', 'c']],
  ])('%s', (_name, command, expected) => {
    expect(tokenize(command)).toStrictEqual(expected)
  })
})
