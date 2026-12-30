import type { DiagnosticCodes } from '@kubb/core'
import type { StudioEventNames } from './runnerEvents.ts'
import type { studioDiagnostics } from './studioDiagnostics.ts'

declare global {
  namespace Kubb {
    interface DiagnosticRegistry extends DiagnosticCodes<typeof studioDiagnostics> {}
    interface EventNameRegistry extends StudioEventNames {}
  }
}
