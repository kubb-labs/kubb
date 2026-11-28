import process from 'node:process'

/**
 * The working directory and environment core reads instead of `process`, so another runtime can
 * provide them. The fs storage, git inputs, and the Kubb home folder resolve through it. Timing,
 * the process ID, and runtime versions still come from `process` directly.
 */
export type Host = {
  cwd(): string
  env(): Record<string, string | undefined>
}

export const host: Host = {
  cwd: () => process.cwd(),
  env: () => process.env,
}
