/**
 * The problem with a config that still sets `security`, which v6 removed, or `undefined`. Ignoring the option would
 * open the files and hosts it closed, so the run stops instead.
 */
export function removedOptionProblem(config: object): { message: string; help: string } | undefined {
  if (!('security' in config) || config.security === undefined) return undefined

  return {
    message: 'Kubb v6 has no `security` option, so it cannot limit what a `$ref` reads.',
    help: 'Remove `security` from the config, and limit the process itself, such as with a container or `node --permission`. See https://kubb.dev/docs/6.x/migrate/from-v5#security',
  }
}
