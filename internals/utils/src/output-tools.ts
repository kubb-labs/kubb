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
  bun: {
    command: 'bun',
    // --no-script so a `fmt` script in package.json does not run in place of the formatter.
    // --ignore-path so `.gitignore` is not read: generated output dirs are usually gitignored, and bun skips those even when named.
    args: (outputPath: string) => ['fmt', '--no-script', '--ignore-path=.prettierignore', outputPath],
    errorMessage: 'Bun not found',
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
  bun: {
    command: 'bun',
    // --no-script so a `lint` script in package.json does not run in place of the linter.
    args: (outputPath: string) => ['lint', '--fix', '--no-script', '--no-ignore', outputPath],
    errorMessage: 'Bun not found',
  },
} as const satisfies Record<string, ToolCommand>

const OUTPUT_HELP = "Set `output.path` to the folder to generate into, and `output.format` and `output.lint` to `'auto'`, `false`, or a listed tool."

/** What to do about each option of Kubb 5 that Kubb 6 removed. */
const REMOVED_OPTIONS = {
  security: 'Remove it. Kubb now reads the files and URLs a `$ref` names. To limit that, run Kubb with `node --permission` or in a container.',
  parsers: 'Remove it, since Kubb prints TypeScript and TSX itself. Move an `extension` to `output.extension`.',
  storage: 'Remove it, since Kubb writes the files itself. To place them yourself, set `output.write: false` and read the `text` of each file in the result.',
}

type ConfigProblem = { message: string; help: string }

/**
 * What a JavaScript config can get wrong without a type error, and how to fix it, or `undefined`.
 */
export function configProblem(config: { output: { path?: unknown; format?: unknown; lint?: unknown } }): ConfigProblem | undefined {
  for (const [option, help] of Object.entries(REMOVED_OPTIONS)) {
    if ((config as Record<string, unknown>)[option] !== undefined) return { message: `\`${option}\` is not an option in Kubb 6.`, help }
  }

  const { output } = config
  if (typeof output.path !== 'string' || output.path === '') {
    return { message: '`output.path` is required: set it to the folder to generate into.', help: OUTPUT_HELP }
  }
  const tools = [
    ['output.format', output.format, Object.keys(formatters)],
    ['output.lint', output.lint, Object.keys(linters)],
  ] as const
  for (const [option, value, known] of tools) {
    const text = String(value)
    // Any falsy value turns the pass off, as `runOutputPasses` reads it.
    if (!value || value === 'auto' || (typeof value === 'string' && known.includes(value))) continue
    return {
      message: `\`${option}\` is "${text}", which is not a known tool. Use 'auto', false, or one of: ${known.join(', ')}.`,
      help: OUTPUT_HELP,
    }
  }
  return undefined
}

/**
 * Preference order for `format: 'auto'`, most-preferred first. Spelled out rather than taken from
 * the table's key order, which is arbitrary and would silently change what `auto` picks.
 *
 * `bun` is left out: a `bun` on PATH does not mean the project formats with it, and one older than
 * 1.4.4 has no `bun fmt`.
 */
export const FORMATTER_PREFERENCE = ['oxfmt', 'biome', 'prettier'] as const

/**
 * Preference order for `lint: 'auto'`, most-preferred first. `bun` is left out, as it is for the formatter.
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
 * Returns the first installed executable from `candidates`, or `undefined` when none are found.
 *
 * Not memoized: a long-running host that probes repeatedly should cache the result itself, and a
 * `--watch` build should keep noticing a tool installed mid-session.
 */
export async function detectTool<TName extends string>(candidates: ReadonlyArray<TName>, cwd?: string): Promise<TName | undefined> {
  for (const candidate of candidates) {
    if (await isToolAvailable(candidate, cwd)) {
      return candidate
    }
  }

  return undefined
}

/**
 * Splits a command string into arguments without running a shell. Whitespace separates arguments,
 * single and double quotes group text, and a quoted part next to an unquoted one forms one
 * argument, so `--flag="a b"` stays `--flag=a b`. Backslashes, pipes, `&&`, globs, and variables
 * get no special meaning.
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
  return (command.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map((token) => token.replace(/"([^"]*)"|'([^']*)'/g, '$1$2'))
}
