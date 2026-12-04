import path from 'node:path'
import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { CONFIG_EXTENSIONS, createFileChangeTracker, findConfigFile, loadConfigFile } from '@internals/shared'
import {
  type Config,
  createCliReporter,
  createKubb,
  type Diagnostic,
  Diagnostics,
  type GenerationResult,
  getInputKind,
  type KubbHooks,
  Hookable,
  logLevel as logLevels,
} from '@kubb/core'
import { defineTool } from 'tmcp/tool'
import { tool } from 'tmcp/utils'
import * as v from 'valibot'
import { checkConfigPath, checkInputPath, checkOutputPath, clientHarness, formatDiagnostics, truncateOutput } from '../utils.ts'
import { session } from '../session.ts'

const generateSchema = v.object({
  configPath: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.description(
        `Path to the Kubb config file inside the working directory, such as ./kubb.config.ts (supports ${CONFIG_EXTENSIONS.join(', ')}). Found automatically when omitted`,
      ),
    ),
  ),
  inputPath: v.optional(
    v.pipe(
      v.string(),
      v.minLength(1),
      v.description('Path inside the working directory, or http(s) URL on a public host, of the OpenAPI/Swagger spec. Overrides `input` in the config'),
    ),
  ),
  outputPath: v.optional(
    v.pipe(v.string(), v.minLength(1), v.description('Directory inside the working directory for the generated files. Overrides `output.path` in the config')),
  ),
  logLevel: v.optional(
    v.pipe(
      v.picklist(['silent', 'info', 'verbose']),
      v.description('Log level passed to a config that exports a function. It does not change what this tool returns'),
    ),
    'info',
  ),
})

/**
 * Checks the spec and the output folder against the working directory, and returns the reason when one is refused.
 * The AI client supplies them or wrote them to the config, and `output.clean` empties the output folder.
 * Core resolves both against `config.root`, which the loader already made absolute, so the check does as well.
 * `file` is the config that holds `output` when the AI client did not pass it.
 */
function specPath(input: Config['input']): string | undefined {
  return typeof input === 'string' && getInputKind(input) !== 'inline' ? input : undefined
}

async function checkPaths({
  root,
  base,
  input,
  output,
  file,
}: {
  root: string
  base: string
  input?: string
  output?: string
  file?: string
}): Promise<string | undefined> {
  const refusal = output ? await checkOutputPath({ outputPath: output, root, base, source: file ? `output.path in ${file}` : undefined }) : undefined
  if (refusal) return refusal
  return input ? checkInputPath({ input, root, base }) : undefined
}

async function resolveConfigFile({ configPath, base }: { configPath?: string; base: string }): Promise<{ file: string } | { error: string }> {
  if (configPath) return checkConfigPath(configPath)
  const file = findConfigFile(base)
  if (file) return { file }
  return {
    error: `No config file found. Pass configPath, run kubb init, or create one of: ${CONFIG_EXTENSIONS.map((extension) => `kubb.config${extension}`).join(', ')}`,
  }
}

/**
 * The summary `kubb generate` prints for a run, rendered by the CLI's own reporter: `✓ Generated 14 files · 11
 * unchanged`, then `3 modified · +11 −7` and the run's time. Colored only for Claude Code, whose terminal renders ANSI.
 */
async function renderSummary(result: GenerationResult): Promise<string> {
  const lines: Array<string> = []
  const reporter = createCliReporter({
    render: (summary, { title }) => {
      if (title) lines.push(title)
      lines.push(...summary)
    },
  })
  const colored = session.isClaudeCode()
  // `styleText` colors only a terminal, and stdout here is the client's pipe, so Claude Code's colors are forced.
  const previous = process.env.FORCE_COLOR
  if (colored) process.env.FORCE_COLOR = '1'
  try {
    await reporter.report(result, { logLevel: logLevels.info })
  } finally {
    delete process.env.FORCE_COLOR
    if (previous !== undefined) process.env.FORCE_COLOR = previous
  }
  const text = lines.join('\n')
  return colored ? text : stripVTControlCharacters(text)
}

/**
 * Reports the run as `kubb generate` shows it in a terminal: one step per finished plugin, then writing the files,
 * each with the line the CLI prints. A client that asked for progress shows the latest one.
 */
function reportPluginProgress(hooks: Hookable<KubbHooks>): void {
  let total = 1
  let done = 0
  const step = (message: string) => session.progress({ progress: Math.min(++done, total), total, message })
  hooks.hook('kubb:generation:start', ({ config }) => {
    // Each plugin, then the write.
    total = config.plugins.length + 1
    done = 0
  })
  hooks.hook('kubb:plugin:end', ({ plugin, duration, success }) => step(`${plugin.name} ${success ? 'completed' : 'failed'} in ${Math.round(duration)}ms`))
  hooks.hook('kubb:files:processing:start', ({ files }) => step(`Writing ${files.length} files`))
}

/**
 * Counts what the run changes in its output, as the CLI counts it, and renders the summary the CLI prints for it when
 * the generation ends. `summary()` is empty until then.
 */
function collectSummary(hooks: Hookable<KubbHooks>): { summary: () => string } {
  const tracker = createFileChangeTracker({ hooks, enabled: true })
  let summary = ''
  hooks.hook('kubb:generation:end', async ({ config, storage, diagnostics = [], filesCreated = 0, status = 'success', hrStart = process.hrtime() }) => {
    const run = tracker.take()
    const counted = run && status !== 'failed' ? await run.count({ config, storage }) : undefined
    const report: GenerationResult = { config, diagnostics, filesCreated, filesUnchanged: run?.filesUnchanged ?? 0, dryRun: false, status, hrStart }
    if (counted) {
      const { unchanged, fromLockfile, ...changes } = counted
      Object.assign(report, {
        filesCreated: changes.added + changes.modified + unchanged,
        filesUnchanged: unchanged,
        filesFromLockfile: fromLockfile,
        fileChanges: changes,
      })
    }
    summary = await renderSummary(report)
  })
  return { summary: () => summary }
}

function withOverrides({ userConfig, input, output }: { userConfig: Config; input?: string; output?: string }): Config {
  return {
    ...userConfig,
    input: input ?? userConfig.input,
    output: output ? { ...userConfig.output, path: output } : userConfig.output,
  }
}

export const generateTool = defineTool(
  {
    name: 'kubb_generate',
    title: 'Generate code with Kubb',
    description:
      'Run the Kubb build from kubb.config.ts and write the generated files, such as TypeScript types, clients, hooks, schemas, and mocks, to the output directory. Use it after the OpenAPI spec, the config, or the installed extensions changed. It overwrites the generated files, and it empties the output directory first when the config sets `output.clean`, so run `kubb generate --diff` first to preview the changes without writing. A project needs a config before this works: create one with `kubb init`. A config that exports an array runs only its first entry. Returns the summary `kubb generate` prints: the files it generated, then how many it added, modified, and deleted with the lines each gained and lost, and the warnings. On failure, an error with each diagnostic as text and JSON: its code, location, cause, fix, and docs link. A client that asks for progress gets a step for each plugin and one for the write.',
    schema: generateSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
  async function generate(schema: v.InferInput<typeof generateSchema>) {
    const { configPath, inputPath: input, outputPath: output, logLevel } = schema
    const messages: Array<string> = []

    /**
     * The failure response: the diagnostics as text and JSON, then the messages collected so far,
     * such as warnings, so the agent sees everything the run said.
     */
    const failure = (title: string, diagnostics: ReadonlyArray<Diagnostic>) => {
      const serialized = diagnostics.map((diagnostic) => Diagnostics.serialize(diagnostic))
      const log = messages.length ? `\n\nMessages:\n${messages.join('\n')}` : ''
      // The diagnostics come first, so a cut keeps them and drops the JSON and the messages after them.
      return tool.error(
        truncateOutput(
          `${title}:\n${formatDiagnostics(diagnostics)}\n\n\`\`\`json\n${JSON.stringify(serialized, null, 2)}\n\`\`\`${log}`,
          () => 'Fix the diagnostics shown first, then call kubb_generate again.',
        ),
      )
    }

    try {
      const hooks = new Hookable<KubbHooks>()

      const notify = (type: string, message: string, data?: Record<string, unknown>) => {
        messages.push(data ? `${type}: ${message} ${JSON.stringify(data)}` : `${type}: ${message}`)
      }

      hooks.hook('kubb:error', ({ error }) => notify('ERROR', error.message))
      hooks.hook('kubb:warn', ({ message }) => notify('WARN', message))
      hooks.hook('kubb:diagnostic', ({ diagnostic }) => notify('DIAGNOSTIC', diagnostic.message, Diagnostics.serialize(diagnostic)))
      reportPluginProgress(hooks)

      const { summary } = collectSummary(hooks)

      const base = path.resolve(process.cwd())
      const found = await resolveConfigFile({ configPath, base })
      if ('error' in found) return tool.error(found.error)
      const { file } = found

      let userConfig: Config
      try {
        userConfig = (await loadConfigFile<Config>({ file, cli: { logLevel, config: configPath } }))[0]
      } catch (error) {
        return failure(`Failed to load config ${file}`, [Diagnostics.from(error)])
      }

      const refusal = await checkPaths({
        root: userConfig.root ?? base,
        base,
        // The config's own input too: the config may hold a path that a symlink now leads outside.
        input: input ?? specPath(userConfig.input),
        output: output ?? userConfig.output?.path,
        file: output ? undefined : file,
      })
      if (refusal) return tool.error(refusal)

      const config = withOverrides({ userConfig, input, output })

      notify('CONFIG_READY', 'Configuration ready')

      // The client may have written the config's input too, so every spec reads `$ref` files inside the working directory and public hosts only.
      const kubb = createKubb(config, { hooks, harness: clientHarness({ base, security: config.security }) })
      const result = await kubb.generate()
      notify('BUILD_END', `Build complete - Generated ${result.files.length} files`)

      const problems = result.diagnostics.filter(Diagnostics.isProblem)
      const errors = problems.filter((diagnostic) => diagnostic.severity === 'error')
      if (errors.length > 0) {
        notify('BUILD_FAILED', `Build failed with ${errors.length} diagnostic(s)`)

        return failure('Build failed', problems)
      }

      notify('BUILD_SUCCESS', `Build completed successfully - Generated ${result.files.length} files`)

      return tool.text(truncateOutput(`${summary()}\n\n${messages.join('\n')}`, () => 'Later warnings are left out.'))
    } catch (caughtError) {
      return failure('Build error', [Diagnostics.from(caughtError)])
    }
  },
)
