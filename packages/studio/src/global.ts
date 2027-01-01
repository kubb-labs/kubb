import type { DiagnosticCodes } from '@kubb/core'
import type { studioDiagnostics } from './socket/studio-diagnostics.ts'

declare global {
  namespace Kubb {
    interface DiagnosticRegistry extends DiagnosticCodes<typeof studioDiagnostics> {}
  }
}
