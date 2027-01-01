import { Diagnostics as CoreDiagnostics } from '@kubb/core'

type ExtensionDiagnostics = Pick<typeof CoreDiagnostics, 'Error' | 'code' | 'isError' | 'hasError' | 'report' | 'register'>

/**
 * What an extension needs to report a problem. Hosts that format or count diagnostics use `Diagnostics` from `@kubb/core`.
 *
 * @example Stop the generation with a coded problem
 * ```ts
 * throw new Diagnostics.Error({
 *   code: Diagnostics.code.invalidPluginOptions,
 *   severity: 'error',
 *   message: '`enumType` must be `literal` or `const`.',
 *   help: 'Correct `enumType` in your `kubb.config.ts`.',
 * })
 * ```
 *
 * @example Report a problem and continue
 * ```ts
 * Diagnostics.report({ code: Diagnostics.code.unsupportedFormat, severity: 'warning', message: 'Unknown format `money`.' })
 * ```
 */
export const Diagnostics: ExtensionDiagnostics = CoreDiagnostics
