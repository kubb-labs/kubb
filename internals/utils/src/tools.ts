import { x } from 'tinyexec'

/**
 * How one formatter or linter is invoked: the executable, the argv it takes for an output
 * directory, and what to report when it is not installed.
 */
export type ToolCommand = {
  command: string
  args: (outputPath: string) => Array<string>
  errorMessage: string
}

/**
 * CLI command descriptors for each supported code formatter.
 */
export const formatters = {
  prettier: {
    command: 'prettier',
    args: (outputPath: string) => ['--ignore-unknown', '--write', outputPath],
    errorMessage: 'Prettier not found',
  },
  biome: {
    command: 'biome',
    args: (outputPath: string) => ['format', '--write', outputPath],
    errorMessage: 'Biome not found',
  },
  oxfmt: {
    command: 'oxfmt',
    args: (outputPath: string) => [outputPath],
    errorMessage: 'Oxfmt not found',
  },
} as const satisfies Record<string, ToolCommand>

/**
 * CLI command descriptors for each supported linter.
 */
export const linters = {
  eslint: {
    command: 'eslint',
    args: (outputPath: string) => [outputPath, '--fix'],
    errorMessage: 'Eslint not found',
  },
  biome: {
    command: 'biome',
    args: (outputPath: string) => ['lint', '--fix', outputPath],
    errorMessage: 'Biome not found',
  },
  oxlint: {
    command: 'oxlint',
    // --no-ignore so oxlint lints the folder even when it's gitignored (generated output dirs usually are).
    args: (outputPath: string) => ['--fix', '--no-ignore', outputPath],
    errorMessage: 'Oxlint not found',
  },
} as const satisfies Record<string, ToolCommand>

/**
 * How to fix a config that `configProblem` rejects.
 */
export const INVALID_CONFIG_HELP =
  "Set `output.path` to the folder to generate into, and `output.format` and `output.lint` to `'auto'`, `false`, or a listed tool."

/**
 * The problem with `output` fields a JavaScript config can get wrong without a type error, or `undefined`.
 */
export function configProblem(output: { path?: unknown; format?: unknown; lint?: unknown }): string | undefined {
  if (typeof output.path !== 'string' || output.path === '') return '`output.path` is required: set it to the folder to generate into.'
  const tools = [
    ['output.format', output.format, Object.keys(formatters)],
    ['output.lint', output.lint, Object.keys(linters)],
  ] as const
  for (const [option, value, known] of tools) {
    // Any falsy value turns the pass off, as `runOutputPasses` reads it.
    if (!value || value === 'auto' || (typeof value === 'string' && known.includes(value))) continue
    return `\`${option}\` is "${String(value)}", which is not a known tool. Use 'auto', false, or one of: ${known.join(', ')}.`
  }
  return undefined
}

/**
 * Preference order for `format: 'auto'`, most-preferred first. Spelled out rather than taken from
 * the table's key order, which is arbitrary and would silently change what `auto` picks.
 */
export const FORMATTER_PREFERENCE = ['oxfmt', 'biome', 'prettier'] as const

/**
 * Preference order for `lint: 'auto'`, most-preferred first.
 */
export const LINTER_PREFERENCE = ['oxlint', 'biome', 'eslint'] as const

/**
 * Whether `name` is on PATH or in a `node_modules/.bin` above `cwd` and answers `--version` with a zero exit.
 */
async function isToolAvailable(name: string, cwd?: string): Promise<boolean> {
  return x(name, ['--version'], { throwOnError: false, nodeOptions: { cwd, stdio: 'ignore' } }).then(
    ({ exitCode }) => exitCode === 0,
    () => false,
  )
}

/**
 * Returns the first installed executable from `candidates`, or `null` when none are found.
 *
 * Not memoized: a long-running host that probes repeatedly should cache the result itself, and a
 * `--watch` build should keep noticing a tool installed mid-session.
 */
export async function detectTool<TName extends string>(candidates: ReadonlyArray<TName>, cwd?: string): Promise<TName | null> {
  for (const candidate of candidates) {
    if (await isToolAvailable(candidate, cwd)) {
      return candidate
    }
  }

  return null
}

/**
 * Splits a command string into arguments the way a shell would, without running one. Whitespace
 * separates arguments, single and double quotes group text, and quoted and unquoted fragments next
 * to each other form one argument, so `--flag="a b"` stays `--flag=a b`. A backslash escapes a
 * quote, or whitespace outside quotes. Before any other character it stays as is, so Windows paths
 * keep working. Pipes, `&&`, globs, and variables get no special meaning.
 *
 * @example
 * ```ts
 * tokenize('git commit -m "initial commit"')
 * // → ['git', 'commit', '-m', 'initial commit']
 * tokenize('prettier --config="my config.json" .')
 * // → ['prettier', '--config=my config.json', '.']
 * ```
 */
export function tokenize(command: string): Array<string> {
  const tokens: Array<string> = []
  let current = ''
  // `true` once the argument has a character or a pair of quotes, so `""` gives an empty argument.
  let started = false

  for (let index = 0; index < command.length; index++) {
    if (/\s/.test(command[index]!)) {
      if (started) tokens.push(current)
      current = ''
      started = false
      continue
    }
    const piece = readPiece({ command, index })
    current += piece.text
    index = piece.end
    started = true
  }
  if (started) tokens.push(current)

  return tokens
}

function readPiece({ command, index }: { command: string; index: number }): { text: string; end: number } {
  const char = command[index]!
  if (char === '"' || char === "'") return readQuoted({ command, start: index + 1, quote: char })
  // Only a quote or whitespace is escaped, so a backslash in a Windows path stays.
  if (char === '\\' && /^["'\s]$/.test(command[index + 1] ?? '')) return { text: command[index + 1]!, end: index + 1 }
  return { text: char, end: index }
}

function readQuoted({ command, start, quote }: { command: string; start: number; quote: '"' | "'" }): { text: string; end: number } {
  let text = ''
  for (let index = start; index < command.length; index++) {
    const char = command[index]!
    if (char === quote) return { text, end: index }
    if (quote === '"' && char === '\\' && command[index + 1] === '"') index++
    text += command[index]
  }
  return { text, end: command.length }
}
