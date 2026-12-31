import type { DiagnosticCodes } from '@kubb/core'
import type { StudioEventNames } from './socket/runner-events.ts'
import type { studioDiagnostics } from './socket/studio-diagnostics.ts'

declare global {
  namespace Kubb {
    interface DiagnosticRegistry extends DiagnosticCodes<typeof studioDiagnostics> {}
    interface EventNameRegistry extends StudioEventNames {}
  }
}
