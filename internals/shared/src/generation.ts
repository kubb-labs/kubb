import { createHash } from 'node:crypto'
import { type Diagnostic, Diagnostics } from '@kubb/core'

/** The content fingerprint Studio compares builds by. Runner generations and CI uploads must agree on it. */
export const hashOf = (content: string) => createHash('sha1').update(content).digest('hex').slice(0, 16)

/**
 * Folds error-severity diagnostics into one thrown error so logs name the failing plugin or pass. A failed git checkout
 * keeps its own diagnostic, since Studio reads the code to tell that the repository could not be read.
 */
export function generationFailure(diagnostics: ReadonlyArray<Diagnostic>): Error {
  const errors = diagnostics.filter(Diagnostics.isProblem).filter((diagnostic) => diagnostic.severity === 'error')
  const gitFailure = errors.find(({ code }) => code === Diagnostics.code.gitInputFailed)
  if (gitFailure) return new Diagnostics.Error(gitFailure)

  const reasons = errors.map((diagnostic) => (diagnostic.plugin ? `${diagnostic.plugin}: ${diagnostic.message}` : diagnostic.message))

  if (!reasons.length) return new Error('Generation failed')

  return new Error(`Generation failed: ${reasons.length} error${reasons.length === 1 ? '' : 's'}: ${reasons.join('; ')}`)
}
