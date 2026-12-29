import process from 'node:process'

/**
 * The working directory and environment core reads instead of `process`, so another runtime can
 * provide them. The config root, git inputs, and the Kubb home folder resolve through it. Timing,
 * the process ID, and runtime versions come from `process` directly.
 */
export type Host = {
  cwd(): string
  env(): NodeJS.ProcessEnv
}

export const host: Host = {
  cwd: () => process.cwd(),
  env: () => process.env,
}
