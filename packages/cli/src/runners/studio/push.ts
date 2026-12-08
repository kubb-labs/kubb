import process from 'node:process'
import { styleText } from 'node:util'
import { read } from '@internals/utils'
import { Diagnostics, logLevel as logLevelMap } from '@kubb/core'
import { pushInput } from '@kubb/studio'
import { runStudio, type StudioOptions } from './run.ts'
import type { command } from '../../commands/studio/push.ts'
import type { CommandRunner } from 'gunshi'

export type PushOptions = Pick<StudioOptions, 'studioUrl' | 'logLevel'> & {
  /** Path to the OpenAPI document to push. */
  input: string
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
 * Reads the spec file and pushes it to a connected runner through Kubb Studio, which saves it on the runner and
 * queues a generation. A `--json` run prints the queued run as one JSON object.
 */
export async function push(options: PushOptions): Promise<void> {
  const quiet = logLevelMap[options.logLevel ?? 'info'] <= logLevelMap.silent
  const write = options.json ? (line: string) => console.error(line) : (line: string) => console.log(line)
  const step = (message: string) => {
    if (!quiet) write(message)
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
    const input = await read(options.input).catch(() => {
      throw invalidArgument(`Could not read the spec at ${options.input}`)
    })

    const run = await pushInput({ studioUrl: options.studioUrl, apiKey, runner, input, config: toConfigRef(options.entry) })
    const result: PushResult = {
      id: run.id,
      status: run.status,
      queuePosition: run.queuePosition,
      runnerUrl: new URL(`/runners/${run.runner?.slug ?? runner}`, `${options.studioUrl}/`).toString(),
    }

    step(`✓ Pushed ${options.input} to ${run.runner?.slug ?? runner}`)
    step(result.queuePosition ? `✓ Queued run ${result.id} at position ${result.queuePosition}` : `✓ Started run ${result.id}`)

    if (options.json) console.log(JSON.stringify(result))
    else if (!quiet) console.log(`\n  ${styleText('dim', 'View'.padEnd(7))} ${styleText('cyan', result.runnerUrl)}`)
  } catch (error) {
    step('✖ Push failed')
    if (options.json) console.log(JSON.stringify({ status: 'failed', diagnostics: [Diagnostics.serialize(Diagnostics.from(error))] }))
    throw error
  }
}

export const runner: CommandRunner<{ args: typeof command.args; extensions: {} }> = ({ values }) =>
  runStudio(values, (options) => push({ ...options, input: values.input, runner: values.runner, entry: values.entry, json: values.json }), {
    json: values.json,
  })
