import { exitCode } from '@kubb/core/internal/terminal'
import { Diagnostics } from '@kubb/core'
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
 * Loads `kubb studio` from `@kubb/studio`, an optional peer. Without the package it prints how to install it, sets the
 * exit code, and resolves `undefined`. A broken install still throws what broke.
 */
export async function loadStudio(
  load: () => Promise<typeof import('@kubb/studio/cli')> = () => import('@kubb/studio/cli'),
): Promise<typeof import('@kubb/studio/cli') | undefined> {
  try {
    return await load()
  } catch (error) {
    if (!isMissing(error)) throw error

    const missing = Diagnostics.format({
      code: Diagnostics.code.missingDependency,
      severity: 'error',
      message: `Missing dependency: ${PACKAGE_NAME}. \`kubb studio\` needs it.`,
      help: `Add ${PACKAGE_NAME} as a devDependency: npm i -D ${PACKAGE_NAME}@${version}`,
    })
    console.error(missing.join('\n'))
    process.exitCode = exitCode.failure

    return undefined
  }
}
