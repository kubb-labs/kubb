import process from 'node:process'
import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { findConfigFile } from '@internals/shared'
import { toError } from '@internals/utils'
import { type Config, checkoutGitInput, Diagnostics, getInputKind } from '@kubb/core'
import { trackRun } from '../../telemetry.ts'
import { loadConfigs } from '../../config.ts'
import { pluralize } from '../../ui/text.ts'
import { logCommandSummary } from '../../ui/summary.ts'

export type ValidateOptions = {
  /**
   * Path, URL, or git input (`git+<repo>#<ref>:<path>`) of the specification to validate.
   */
  input: string
  configPath?: string
}

/**
 * Validates `input` with the configured adapters, falling back to OpenAPI when no config exists.
 * Exits the process with code 1 on validation failure or missing dependency.
 */
export async function run({ input, configPath }: ValidateOptions): Promise<void> {
  const hrStart = process.hrtime()
  const report = trackRun({ command: 'validate', hrStart })
  let adapterName: string | undefined

  try {
    const configFile = configPath ?? findConfigFile()
    // A config found by search that does not load must not block validating a file; an explicit `--config` still fails.
    const loaded = configFile
      ? await loadConfigs({ configPath: configFile, input }).catch((error) => {
          if (configPath) throw error
        })
      : undefined
    const fallback = async () => {
      adapterName = '@kubb/adapter-oas'
      const { adapterOas } = await import('@kubb/adapter-oas')
      return [{ adapter: adapterOas(), input }]
    }
    // An array config often repeats one adapter, so each adapter and input pair is validated once.
    const unique = new Map(
      (loaded?.configs ?? []).map((config) => {
        const resolved = getInputKind(input) === 'file' ? resolve(config.root || process.cwd(), input) : input
        return [`${config.adapter?.name}\0${resolved}`, { adapter: config.adapter, input: resolved }] as const
      }),
    )
    const targets: Array<{ adapter: Config['adapter']; input: string }> = loaded ? [...unique.values()] : await fallback()
    if (!targets.length)
      throw new Diagnostics.Error({
        code: Diagnostics.code.configFailed,
        severity: 'error',
        message: 'The Kubb config contains no configurations to validate.',
      })
    for (const target of targets) {
      adapterName = target.adapter?.name
      if (!target.adapter)
        throw new Diagnostics.Error({
          code: Diagnostics.code.adapterRequired,
          severity: 'error',
          message: 'No adapter is configured. Set adapter in your Kubb config to validate this specification.',
        })
      const checkout = getInputKind(target.input) === 'git' ? await checkoutGitInput(target.input) : undefined
      try {
        await target.adapter.validate(checkout?.path ?? target.input, { throwOnError: true })
      } finally {
        await checkout?.dispose()
      }
    }
    const specifications = new Set(targets.map((target) => target.input)).size
    const adapterNames = [...new Set(targets.flatMap((target) => target.adapter?.name ?? []))]
    await report({ status: 'success' })

    logCommandSummary({
      title: 'Validation passed',
      status: 'success',
      hrStart,
      lines: [
        `  ${styleText('bold', `${pluralize(specifications, 'specification')} validated`)}`,
        `  ${styleText('dim', 'Input')}    ${styleText('cyan', input)}`,
        `  ${styleText('dim', adapterNames.length === 1 ? 'Adapter' : 'Adapters')}  ${adapterNames.join(', ')}`,
      ],
    })
  } catch (error) {
    await report({ status: 'failed' })
    const message = toError(error).message
    const missingAdapter = adapterName === '@kubb/adapter-oas' && /(?:Cannot find|Cannot resolve|not found)[\s\S]*@kubb\/adapter-oas/.test(message)
    logCommandSummary({
      title: missingAdapter ? 'Could not validate' : 'Validation failed',
      status: 'failed',
      hrStart,
      lines: [
        `  ${styleText('dim', 'Input')}    ${styleText('cyan', input)}`,
        `  ${styleText('dim', 'Adapter')}  ${adapterName ?? 'not configured'}${missingAdapter ? ' · not installed' : ''}`,
        '',
        styleText('bold', missingAdapter ? 'Required package' : 'Validation error'),
        `  ${styleText('red', message)}`,
        ...(missingAdapter
          ? ['', 'Install it with:', styleText('cyan', '  npm install @kubb/adapter-oas'), styleText('cyan', '  pnpm add @kubb/adapter-oas')]
          : []),
      ],
    })

    // `exitCode`, not `exit()`, so the telemetry payload queued by `report` is flushed first.
    process.exitCode = 1
  }
}
