import type { AdapterArazzoResolvedOptions } from './types.ts'

/**
 * Extension key stamped on each workflow's `GenericOperationNode.extensions`.
 */
export const ARAZZO_EXTENSION_KEY = 'x-kubb-arazzo' as const

/**
 * Default options applied by `adapterArazzo()` when omitted, matching `@kubb/adapter-oas` defaults.
 */
export const DEFAULT_ADAPTER_ARAZZO_OPTIONS = {
  validate: false,
  discriminator: 'preserve',
  enums: 'inline',
  enumSuffix: 'enum',
  dateType: 'string',
  integerType: 'bigint',
  unknownType: 'unknown',
  emptySchemaType: 'unknown',
} as const satisfies AdapterArazzoResolvedOptions
