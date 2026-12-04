import { Diagnostics, type Hookable, type KubbHooks } from '@kubb/core'

/**
 * Prints the problems the `agent` reporter never sees, such as a config that fails to load or an error after the
 * last generation, in the same labeled format. Problems inside a generation are left to the reporter, which prints
 * them with the run's result, so none is printed twice. The update notice is left out: it is noise to an agent.
 */
export function installAgentFallback({ hooks, write = (line) => console.log(line) }: { hooks: Hookable<KubbHooks>; write?: (line: string) => void }): void {
  let generating = false
  hooks.hook('kubb:generation:start', () => {
    generating = true
  })
  hooks.hook('kubb:generation:end', () => {
    generating = false
  })
  hooks.hook('kubb:diagnostic', ({ diagnostic }) => {
    if (generating || !Diagnostics.isProblem(diagnostic)) return
    write(Diagnostics.format(diagnostic, { audience: 'agent' }).join('\n'))
  })
  hooks.hook('kubb:error', ({ error }) => {
    if (generating) return
    write(Diagnostics.format(Diagnostics.from(error), { audience: 'agent' }).join('\n'))
  })
}
