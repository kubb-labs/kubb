import { getErrorMessage } from '@internals/utils'
import { checkoutGitInput, Diagnostics, getInputKind, type InputKind, type ProblemCode } from '@kubb/core'

// What Studio may send a managed runner as its spec. Not `file` or `object`: a path would read the container's disk.
export const MANAGED_INPUT_KINDS = new Set<InputKind>(['inline', 'url', 'git'])

/**
 * Whether the adapter reads `input` from disk: a file, or a `url` that is not http(s), such as `C:\spec.yaml`.
 */
export function isFileInput(input: string, kind = getInputKind(input)): boolean {
  return kind === 'file' || (kind === 'url' && !/^https?:/i.test(input))
}

export type Checkout = Awaited<ReturnType<typeof checkoutGitInput>>

/**
 * Checks out `input` for a managed runner when it is a git input, so the fetch stays on public addresses. A failed
 * checkout is refused with git's reason, and a canceled one throws the reason of `signal`.
 */
export async function checkoutManagedInput({
  input,
  signal,
  authorization,
  refuse,
}: {
  input: unknown
  signal: AbortSignal
  authorization?: string
  refuse: (refusal: { message: string; code?: ProblemCode }) => Promise<never>
}): Promise<Checkout | undefined> {
  if (typeof input !== 'string' || getInputKind(input) !== 'git') return undefined

  return checkoutGitInput(input, signal, { publicOnly: true, authorization }).catch((error: unknown) => {
    signal.throwIfAborted()
    return refuse({ message: getErrorMessage(error), code: Diagnostics.code.gitInputFailed })
  })
}
