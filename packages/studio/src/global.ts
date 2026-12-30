import type { DiagnosticCodes } from '@kubb/core'
import type { StudioEventNames } from './runner/runner-events.ts'
import type { studioDiagnostics } from './generation/studio-diagnostics.ts'

declare global {
  namespace Kubb {
    interface DiagnosticRegistry extends DiagnosticCodes<typeof studioDiagnostics> {}
    interface EventNameRegistry extends StudioEventNames {}
  }
}
