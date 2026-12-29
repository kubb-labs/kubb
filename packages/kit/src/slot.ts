/**
 * Every memo slot kit keeps, each one for the whole build: `provided` for a shared name under `kit:provide:<name>`,
 * `fromSchemas`, `generatedPaths` and `schemaPaths` (per file extension). What one plugin returned from `setup` is not
 * here. It sits on that plugin's visitor.
 */
export const slot = {
  provided: (name: string) => `kit:provide:${name}`,
  fromSchemas: 'kit:from:schemas',
  generatedPaths: 'kit:from:paths',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const
