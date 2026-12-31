/**
 * The exit codes every command shares. A signal exits with 128 plus its number, as the shell reports it.
 */
export const exitCode = {
  failure: 1,
  usage: 2,
  /** The extensions are installed and only their runtime libraries are not. Studio counts it as installed. */
  librariesMissing: 3,
  sigint: 130,
  sigterm: 143,
} as const satisfies Record<string, number>
