/**
 * Every memo slot kit keeps, each one for the whole build: `provided` for a shared name under `kit:provide:<name>`,
 * `records` for what other plugins read from each plugin, `fromSchemas`, `generatedPaths` and `schemaPaths` (per file
 * extension).
 */
export const slot = {
  provided: (name: string) => `kit:provide:${name}`,
  records: 'kit:records',
  fromSchemas: 'kit:from:schemas',
  generatedPaths: 'kit:from:paths',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const
