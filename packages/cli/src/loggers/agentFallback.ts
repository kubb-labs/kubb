import { Diagnostics, type Hookable, type KubbHooks } from '@kubb/core'

/**
 * Prints the problems the `agent` reporter never sees, in its labeled format: a config that fails to load, an error
 * between generations, or an error that ends a generation before `kubb:generation:end`. A problem inside a generation
 * waits until the generation ends: the reporter prints it with the result, so it is dropped, and so no problem prints
 * twice. Without an end, it prints at the next generation, at `kubb:lifecycle:end`, or on `flush()`. The update notice
 * is left out, since it is noise to an agent.
 *
 * @example
 * `const fallback = installAgentFallback({ hooks })`
 */
export function installAgentFallback({ hooks, write = (line) => console.log(line) }: { hooks: Hookable<KubbHooks>; write?: (line: string) => void }): {
  flush: () => void
} {
  let generating = false
  let pending: Array<string> = []
  const flush = () => {
    for (const lines of pending) write(lines)
    pending = []
  }
  const print = (lines: string) => {
    if (generating) {
      pending.push(lines)
      return
    }
    write(lines)
  }

  hooks.hook('kubb:generation:start', () => {
    flush()
    generating = true
  })
  hooks.hook('kubb:generation:end', () => {
    pending = []
    generating = false
  })
  hooks.hook('kubb:lifecycle:end', () => {
    generating = false
    flush()
  })
  hooks.hook('kubb:diagnostic', ({ diagnostic }) => {
    if (!Diagnostics.isProblem(diagnostic)) return
    print(Diagnostics.format(diagnostic, { audience: 'agent' }).join('\n'))
  })
  hooks.hook('kubb:error', ({ error }) => {
    print(Diagnostics.format(Diagnostics.from(error), { audience: 'agent' }).join('\n'))
  })

  return {
    flush: () => {
      generating = false
      flush()
    },
  }
}
