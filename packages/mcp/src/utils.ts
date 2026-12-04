import path from 'node:path'
import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { CONFIG_EXTENSIONS, configFileCandidates } from '@internals/shared'
import { isRealPathInside } from '@internals/utils'
import { adapterOas } from '@kubb/adapter-oas'
import { createHarness, type Diagnostic, Diagnostics, getInputKind, type Harness, type Security } from '@kubb/core'

/**
 * Renders diagnostics as a plain-text block for an AI assistant, through the same
 * `Diagnostics.format` the CLI uses for agents, without ANSI styling. Each entry keeps the stable
 * code, the source pointer, the cause, the fix, the underlying errors, the docs link, and the issue
 * tracker, so the agent can act on the problem rather than parsing a bare message.
 */
export function formatDiagnostics(diagnostics: ReadonlyArray<Diagnostic>): string {
  return diagnostics.map((diagnostic) => stripVTControlCharacters(Diagnostics.format(diagnostic, { audience: 'agent' }).join('\n'))).join('\n\n')
}

/**
 * Checks a config path the AI client supplies: it must carry a config extension, be named like a file the
 * CLI looks for (`kubb.config.*` or `.kubbrc.*`, also in `.config/` or `configs/`), and stay inside the working
 * directory. The file runs as code, so any other script is refused. Returns the absolute path, or the reason.
 */
export async function checkConfigPath(configPath: string): Promise<{ file: string } | { error: string }> {
  const ext = path.extname(configPath)
  if (!CONFIG_EXTENSIONS.some((extension) => extension === ext)) {
    return { error: `Invalid config file extension "${ext}". Allowed: ${CONFIG_EXTENSIONS.join(', ')}` }
  }
  const base = path.resolve(process.cwd())
  const file = path.resolve(base, configPath)
  if (!configFileCandidates(path.dirname(file)).includes(file)) {
    return { error: `Invalid config file name "${path.basename(file)}". Name it kubb.config${ext} or .kubbrc${ext}` }
  }
  if (!(await isRealPathInside({ target: file, base }))) {
    return { error: 'Invalid config file path: must be within the current working directory' }
  }
  return { file }
}

/**
 * The reason to refuse a spec the AI client supplies: a git input, or a local path outside `base`.
 */
export async function checkInputPath({ input, root, base }: { input: string; root: string; base: string }): Promise<string | undefined> {
  // The adapter reads `http:/host` as a URL too, so a single slash must not pass as a local path.
  if (/^https?:\/+/i.test(input)) return undefined
  if (getInputKind(input) === 'git')
    return 'Invalid inputPath: a git input is not supported, pass an http(s) URL or a path within the current working directory'
  if (!(await isRealPathInside({ target: path.resolve(root, input), base }))) {
    return 'Invalid inputPath: must be an http(s) URL or within the current working directory'
  }
  return undefined
}

/**
 * The harness for a spec the AI client supplies: `$ref` files inside `base` and public hosts only.
 * The `security` of the config applies as it does in the CLI.
 */
export function clientHarness({ base, security }: { base: string; security?: Security }): Harness {
  return createHarness({ root: base, security })
}

/**
 * Reads a spec the AI client supplies, so its `$ref`s may only read files inside `base` and fetch public hosts.
 * Throws when it cannot be read within those limits, and with `throwOnError` also when it is invalid.
 */
export function readClientSpec({ input, base, throwOnError = false }: { input: string; base: string; throwOnError?: boolean }): Promise<void> {
  const source = /^https?:\/+/i.test(input) ? input : path.resolve(base, input)
  return adapterOas().validate(source, { throwOnError, harness: clientHarness({ base }) })
}

/**
 * The most characters a tool returns as text. Claude Code warns above 10,000 tokens and cuts a
 * tool response at 25,000, and 30,000 characters of code or a diff stay under the first number.
 */
export const MAX_OUTPUT_CHARS = 30_000

/**
 * Cuts `text` so that it fits in `MAX_OUTPUT_CHARS` together with a notice that gives both sizes and
 * the text `hint` returns, so the AI client knows the output is partial and what to call next. The cut
 * falls on a line break when one is close to the limit, and never inside a surrogate pair. `hint` is
 * called only for a text that is cut. A text within the limit comes back as is.
 *
 * @example
 * `truncateOutput(output, () => 'Call kubb_diff with format "summary" for the full file list.')`
 */
export function truncateOutput(text: string, hint?: () => string | undefined): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text
  const extra = hint?.()
  const notice = (shown: number) => `\n\n[Output cut: showing the first ${shown} of ${text.length} characters.${extra ? ` ${extra}` : ''}]`
  // The notice is sized with the full length, which has at least as many digits as the shown length.
  const room = Math.max(0, MAX_OUTPUT_CHARS - notice(text.length).length)
  // A line break far before the limit, as one very long line leaves, would drop most of the room.
  const lineEnd = text.lastIndexOf('\n', room)
  let end = lineEnd >= room * 0.75 ? lineEnd : room
  const last = text.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end--
  const kept = text.slice(0, end)
  return `${kept}${notice(kept.length)}`
}

/**
 * Checks a folder Kubb writes to, and may empty with `output.clean`, against the working directory `base`.
 * `outputPath` resolves from `root`, as core resolves it from the config's `root`. Returns the reason when
 * the folder is outside `base`, naming `source` as where the path came from.
 */
export async function checkOutputPath({
  outputPath,
  root,
  base,
  source = 'outputPath',
}: {
  outputPath: string
  root: string
  base: string
  source?: string
}): Promise<string | undefined> {
  if (await isRealPathInside({ target: path.resolve(root, outputPath), base })) return undefined
  return `Invalid ${source}: must be within the current working directory`
}
