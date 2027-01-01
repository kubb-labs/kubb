import { exitCode } from '@kubb/core/internal/terminal'
import { define } from 'gunshi'
import { version } from '../../../package.json'

const PACKAGE_NAME = '@kubb/studio'

/**
 * What the root help lists. `@kubb/studio` holds the command itself, see {@link loadStudio}.
 */
export const command = define({
  name: 'studio',
  description: 'Connect this project to Kubb Studio, or manage its pairing and builds. Alone, it runs `run`.',
})

function isMissing(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false

  return error.code === 'ERR_MODULE_NOT_FOUND' && error.message.includes(`'${PACKAGE_NAME}'`)
}

/**
 * Loads `kubb studio` from `@kubb/studio`, an optional peer. Without the package it prints how to install it, as one
 * line of JSON with `json`, sets the exit code, and resolves `undefined`. A broken install still throws what broke.
 */
export async function loadStudio({
  load = () => import('@kubb/studio/cli'),
  json = false,
}: {
  load?: (() => Promise<typeof import('@kubb/studio/cli')>) | undefined
  json?: boolean | undefined
} = {}): Promise<typeof import('@kubb/studio/cli') | undefined> {
  try {
    return await load()
  } catch (error) {
    if (!isMissing(error)) throw error

    // The root help loads this file, so core loads only for this message.
    const { Diagnostics } = await import('@kubb/core')
    const message = `Missing dependency: ${PACKAGE_NAME}. \`kubb studio\` needs it.`
    const help = `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`
    // The shape of the errors gunshi prints with `--json`, since it never gets to run the command.
    const lines = json
      ? [JSON.stringify({ status: 'error', reason: 'missing_dependency', message: `${message} ${help}` })]
      : Diagnostics.format({ code: Diagnostics.code.missingDependency, severity: 'error', message, help })
    console.error(lines.join('\n'))
    process.exitCode = exitCode.failure

    return undefined
  }
}
