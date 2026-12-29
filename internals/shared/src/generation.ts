import { createHash } from 'node:crypto'
import { isAbsolute, relative, resolve } from 'node:path'
import { type Diagnostic, Diagnostics } from '@kubb/core'

/** A generated file's path relative to `root`, with forward slashes. Runner generations and CI builds key files by it. */
export function relativeStoragePath({ root, filePath }: { root: string; filePath: string }): string {
  return (isAbsolute(filePath) ? relative(resolve(root), filePath) : filePath).replaceAll('\\', '/')
}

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
