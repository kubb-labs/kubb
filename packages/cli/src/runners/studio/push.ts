import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { getErrorMessage, read } from '@internals/utils'
import { type Config, Diagnostics, logLevel as logLevelMap } from '@kubb/core'
import { pushInput } from '@kubb/studio'
import { emitRunEvent, emitRunResult, toEventText, withCommandRun } from '../../ui/commandRun.ts'
import { loadProjectConfigs, runStudio, type StudioOptions } from './run.ts'
import type { command } from '../../commands/studio/push.ts'
import type { CommandRunner } from 'gunshi'

export type PushOptions = Pick<StudioOptions, 'configPath' | 'studioUrl' | 'logLevel'> & {
  /** Path to the OpenAPI document to push. Falls back to the `input` of the project's Kubb config. */
  input?: string
  /** The runner that takes the spec, by its ID or its slug. Falls back to `KUBB_RUNNER_ID`. */
  runner?: string
  /** The config entry on the runner to change and run, by its name or its index. */
  entry?: string
  /** Print the result as one JSON object. */
  json?: boolean
}

type PushResult = {
  id: string
  status: string
  queuePosition?: number
  runnerUrl: string
}

function invalidArgument(message: string, help?: string): Error {
  return new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message, help })
}

/** `--entry 1` names the second entry, and anything that is not a whole number names an entry. */
function toConfigRef(entry: string | undefined): string | number | undefined {
  if (entry === undefined) return undefined

  return /^\d+$/.test(entry) ? Number(entry) : entry
}

/**
 * The spec file to push: the path given, or else the `input` of the project's Kubb config. `--entry` picks the
 * config entry by name or index when it matches one, and the first entry is used otherwise.
 */
async function resolveSpecPath(options: PushOptions): Promise<string> {
  if (options.input) return options.input

  const { configs } = await loadProjectConfigs(options)
  const ref = toConfigRef(options.entry)
  const config: Config = (typeof ref === 'number' ? configs[ref] : configs.find(({ name }) => name === ref)) ?? configs[0]!
  const { input } = config
  if (typeof input !== 'string' || /^https?:\/\//.test(input) || /[\n{]/.test(input)) {
    throw invalidArgument('The `input` of the Kubb config is not a local file.', 'Pass the path of the spec: `kubb studio push ./openapi.yaml`.')
  }

  return path.resolve(config.root, input)
}

/**
 * Reads the spec file and pushes it to a connected runner through Kubb Studio, which saves it on the runner and
 * queues a generation. A `--json` run prints the queued run as one JSON object.
 */
export async function push(options: PushOptions): Promise<void> {
  const hrStart = process.hrtime()
  const quiet = logLevelMap[options.logLevel ?? 'info'] <= logLevelMap.silent
  const write = options.json ? (line: string) => console.error(line) : (line: string) => console.log(line)
  const step = (message: string) => {
    if (!quiet) write(message)
  }
  // The checked line also goes out on the run's events, without its symbol.
  const done = (message: string) => {
    emitRunEvent({ type: 'kubb:message', data: { level: 'success', message } })
    step(`✓ ${message}`)
  }

  try {
    const apiKey = process.env.KUBB_TOKEN
    if (!apiKey)
      throw invalidArgument(
        'An organization API key is required. Set KUBB_TOKEN.',
        'Create one in Kubb Studio under Settings > Organization > Integrations > API.',
      )
    const runner = options.runner ?? process.env.KUBB_RUNNER_ID
    if (!runner) throw invalidArgument('A runner is required. Pass --runner or set KUBB_RUNNER_ID.')
    const specPath = await resolveSpecPath(options)
    const input = await read(specPath).catch(() => {
      throw invalidArgument(`Could not read the spec at ${specPath}`)
    })

    const run = await pushInput({ studioUrl: options.studioUrl, apiKey, runner, input, entry: toConfigRef(options.entry) })
    const result: PushResult = {
      id: run.id,
      status: run.status,
      queuePosition: run.queuePosition,
      runnerUrl: new URL(`/runners/${run.runner?.slug ?? runner}`, `${options.studioUrl}/`).toString(),
    }

    done(`Pushed ${path.relative(process.cwd(), specPath) || specPath} to ${run.runner?.slug ?? runner}`)
    done(result.queuePosition ? `Queued run ${result.id} at position ${result.queuePosition}` : `Started run ${result.id}`)
    emitRunResult({ status: 'success', label: 'Pushed', details: [`View ${result.runnerUrl}`], hrStart })

    if (options.json) console.log(JSON.stringify(result))
    else if (!quiet) console.log(`\n  ${styleText('dim', 'View'.padEnd(7))} ${styleText('cyan', result.runnerUrl)}`)
  } catch (error) {
    emitRunEvent({ type: 'kubb:message', data: { level: 'error', message: toEventText(getErrorMessage(error)) } })
    emitRunResult({ status: 'failed', label: 'Push failed', hrStart })
    step('✖ Push failed')
    if (options.json) console.log(JSON.stringify({ status: 'failed', diagnostics: [Diagnostics.serialize(Diagnostics.from(error))] }))
    throw error
  }
}

export const runner: CommandRunner<{ args: typeof command.args; extensions: {} }> = ({ values }) =>
  runStudio(
    values,
    (options) =>
      withCommandRun({ command: 'studio:push' }, () =>
        push({ ...options, input: values.input, runner: values.runner, entry: values.entry, json: values.json }),
      ),
    {
      json: values.json,
    },
  )
