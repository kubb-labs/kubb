import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defined, isRealPathInside, readIfExists, relativeStoragePath, toError } from '@internals/utils'
import { generationFailure } from '@kubb/core/internal'
import type { InputNode } from '@kubb/ast'
import { type Config, createKubb, createRun, getInputKind, type GitInputOptions, type Run } from '@kubb/core'
import { CodeIndexer } from './code-index.ts'
import type { CodeIndex } from '../protocol.ts'

/**
 * Files a run produced, or the output directory held, keyed by path relative to the project root.
 * `read` returns the content of one of `paths`, or `undefined` when it has none.
 */
export type SourceFiles = { read: (path: string) => Promise<string | undefined>; paths: Set<string> }

/** The config with the formatter, the linter, and `output.postGenerate` off, for a run without `allowExec`. */
export function withoutExec(config: Config): Config {
  return { ...config, output: { ...config.output, format: false, lint: false, postGenerate: [] } }
}

/**
 * Generates the config at `only` and returns the files it produced. It shares schemas with the other `configs` that set
 * the same `shared.path`. The formatter, the linter, and `output.postGenerate` only run with `allowExec`. Throws when
 * any plugin reports an error.
 *
 * A config that sets `output.write` to `false` leaves the disk alone: its files are read from the text Kubb printed.
 */
export async function generate({
  configs,
  only = 0,
  run = createRun(),
  allowExec,
  git,
  codeIndex,
}: {
  configs: Array<Config>
  only?: number | undefined
  run?: Run | undefined
  allowExec: boolean
  git?: GitInputOptions | undefined
  /** Also build the {@link CodeIndex}. Off by default, so a generation that does not send it does no extra work. */
  codeIndex?: boolean
}): Promise<SourceFiles & { input: InputNode | undefined; document: unknown; codeIndex?: CodeIndex }> {
  const config = defined(configs[only])
  const { output } = allowExec ? config : withoutExec(config)
  // A formatter, a linter, or a post-generate command can move code after Kubb printed it.
  const rewritten = Boolean(output.format || output.lint || output.postGenerate?.length)
  const indexer = codeIndex
    ? new CodeIndexer({ run, placeDeclarations: !rewritten, relativePath: (root, filePath) => relativeStoragePath({ root, filePath }) })
    : undefined
  // With `only`, exactly one result is yielded.
  const kubb = createKubb(configs.with(only, { ...config, output }), { run, git })
  const result = defined((await Array.fromAsync(kubb.generate({ only })).finally(() => indexer?.close()))[0])
  if (result.error) throw toError(result.error)
  if (!result.success) throw generationFailure(result.diagnostics)

  const { root } = result.kubb.config
  const texts = new Map(result.files.map((file) => [relativeStoragePath({ root, filePath: file.path }), file.text]))
  return {
    read: result.kubb.config.output.write === false ? async (path) => texts.get(path) : (path) => readIfExists(resolve(root, path)),
    paths: new Set(texts.keys()),
    input: result.input,
    document: result.document,
    ...(indexer && {
      codeIndex: indexer.build({
        input: result.input,
        inputFile: await readInputSource({ input: config.input, root }).then((file) => file && { ...file, adapter: result.kubb.config.adapter }),
      }),
    }),
  }
}

/**
 * The text of an input file inside the project, to place pointers in it. `undefined` for any other input, such as a URL,
 * git, inline or object input: the index then has no input positions.
 */
async function readInputSource({ input, root }: { input: Config['input']; root: string }): Promise<{ text: string; path: string } | undefined> {
  if (typeof input !== 'string' || getInputKind(input) !== 'file') return undefined
  const filePath = resolve(root, input)
  // Its text goes to Studio, so a symlink inside the project must not lead to a file outside it.
  if (!(await isRealPathInside({ target: filePath, base: root }))) return undefined
  const text = await readFile(filePath, 'utf8').catch(() => undefined)
  return text === undefined ? undefined : { text, path: relativeStoragePath({ root, filePath }) }
}
