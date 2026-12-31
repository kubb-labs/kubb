import { Diagnostics } from '@kubb/core'

/**
 * Studio closed with {@link RunnerCloseCode.UNAUTHORIZED}. Hosts forget the token and pair again.
 */
export class InvalidRunnerTokenError extends Diagnostics.Error {
  constructor(studioUrl: string) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: `Kubb Studio rejected this runner's token. It expired or was revoked, or the runner was deleted in ${studioUrl}.`,
      help: 'Pair again with `kubb studio pair`.',
    })
    this.name = 'InvalidRunnerTokenError'
  }
}

/**
 * Studio closed with {@link RunnerCloseCode.INCOMPATIBLE}. Only an upgrade helps.
 */
export class IncompatibleRunnerError extends Diagnostics.Error {
  constructor({ studioUrl, detail }: { studioUrl: string; detail?: string }) {
    super({
      code: Diagnostics.code.studioIncompatible,
      severity: 'error',
      message: `Kubb Studio at ${studioUrl} requires a newer runner${detail ? `: ${detail}` : ''}.`,
      help: 'Upgrade kubb or the Kubb runner image.',
    })
    this.name = 'IncompatibleRunnerError'
  }
}
