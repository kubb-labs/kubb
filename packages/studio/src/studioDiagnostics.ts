import type { ValueOf } from '@internals/utils'
import type { DiagnosticDoc } from '@kubb/core'

/**
 * The codes of Kubb Studio errors, like `Diagnostics.code` for the codes of core.
 */
export const studioDiagnosticCode = {
  buildFailed: 'KUBB_STUDIO_BUILD_FAILED',
  commandRefused: 'KUBB_STUDIO_COMMAND_REFUSED',
  incompatible: 'KUBB_STUDIO_INCOMPATIBLE',
  notPaired: 'KUBB_STUDIO_NOT_PAIRED',
  protocol: 'KUBB_STUDIO_PROTOCOL',
  refused: 'KUBB_STUDIO_REFUSED',
  workerFailed: 'KUBB_STUDIO_WORKER_FAILED',
} as const

/**
 * The title, cause, and fix of every {@link studioDiagnosticCode}. A host passes them to `Diagnostics.register`.
 * The kubb.dev `/reference/diagnostics` sections mirror them.
 */
export const studioDiagnostics = {
  [studioDiagnosticCode.buildFailed]: {
    title: 'Studio build failed',
    cause:
      '`kubb studio build` could not package the generated files: the package is over the size limit, two files map to the same path, a path is too long, or the `dist` build failed.',
    fix: 'Follow the fix in the message. Generate fewer files with `include` or `exclude`, or rename the files that clash.',
  },
  [studioDiagnosticCode.commandRefused]: {
    title: 'Studio command refused',
    cause: 'The runner refused a command from Kubb Studio: a permission is missing, another command is running, or the request is invalid.',
    fix: 'Read the message. Grant a missing permission with `kubb studio permissions`, or wait for the running command to finish.',
  },
  [studioDiagnosticCode.incompatible]: {
    title: 'Runner too old for Kubb Studio',
    cause: 'Kubb Studio closed the connection because it needs a newer runner protocol than this Kubb version speaks.',
    fix: 'Upgrade `kubb` in the project, or pull the latest `kubblabs/kubb-runner` image, then connect again.',
  },
  [studioDiagnosticCode.notPaired]: {
    title: 'Not paired with Kubb Studio',
    cause: 'This machine holds no runner token for the Kubb Studio URL, and it cannot pair here, for example in CI.',
    fix: 'Run `kubb studio pair` on a machine with a browser. In CI, use `kubb studio build` or set `KUBB_STUDIO_PAIRING_CODE`.',
  },
  [studioDiagnosticCode.protocol]: {
    title: 'Unexpected Kubb Studio response',
    cause: 'Kubb Studio answered a pairing or token request without the fields the runner needs.',
    fix: 'Try again later. If it keeps failing, check the Kubb Studio status and update `@kubb/cli`.',
  },
  [studioDiagnosticCode.refused]: {
    title: 'Kubb Studio refused the runner',
    cause:
      'Kubb Studio did not accept the pairing code or the runner token. A code works once and for 5 minutes, and a token stops working once it expires or is revoked.',
    fix: 'A runner an MCP client paired needs a new code from the `kubb_start_runner` tool. Any other runner pairs again with `kubb studio pair`.',
  },
  [studioDiagnosticCode.workerFailed]: {
    title: 'Studio background worker failed',
    cause: 'The `kubb studio start` background worker could not start, stop, or be verified, or it is already running for this project.',
    fix: 'Check `worker.log` (`kubb studio start` prints its path). Run `kubb studio stop` before `kubb studio run`. Set `KUBB_STUDIO_CONTROL_PORT` when another program holds the worker port.',
  },
} satisfies Record<ValueOf<typeof studioDiagnosticCode>, DiagnosticDoc>

declare global {
  namespace Kubb {
    interface DiagnosticRegistry extends Record<ValueOf<typeof studioDiagnosticCode>, DiagnosticDoc> {}
  }
}
