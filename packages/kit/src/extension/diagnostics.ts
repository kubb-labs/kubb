import { Diagnostics as CoreDiagnostics } from '@kubb/core'

type ExtensionDiagnostics = Pick<typeof CoreDiagnostics, 'Error' | 'error' | 'warn' | 'info' | 'report' | 'code' | 'register' | 'isError' | 'hasError'>

/**
 * What an extension needs to report a problem. Kubb adds the name of the plugin that reports. Hosts that format or count
 * diagnostics use `Diagnostics` from `@kubb/core`.
 *
 * @example Report a problem and continue
 * `Diagnostics.warn('Enum has no values.', { help: 'Add values to the enum.' })`
 *
 * @example Stop the plugin
 * `throw new Diagnostics.Error('No support for Pet.')`
 */
export const Diagnostics: ExtensionDiagnostics = CoreDiagnostics
