import completion from '@gunshi/plugin-completion'
import type { Plugin } from 'gunshi/plugin'

const logLevels = [
  { value: 'silent', description: 'Print nothing but errors' },
  { value: 'info', description: 'Print the progress and the summary' },
  { value: 'verbose', description: 'Print every step' },
]

/**
 * The gunshi plugin behind `kubb complete <shell>`. It completes the subcommands and their flags from the command
 * definitions, and the values listed here, which a definition does not hold.
 */
export function completionPlugin(): Plugin {
  return completion({
    config: {
      entry: { args: { logLevel: { handler: () => logLevels } } },
      subCommands: {
        telemetry: {
          args: {
            action: {
              handler: () => [
                { value: 'status', description: 'Show the setting' },
                { value: 'enable', description: 'Turn telemetry on' },
                { value: 'disable', description: 'Turn telemetry off' },
              ],
            },
          },
        },
      },
    },
  })
}
