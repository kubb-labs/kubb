/**
 * Every memo slot kit keeps. Per plugin under `<plugin>:<slot>`, `provided` for a shared name under `kit:provide:<name>`,
 * and the build-wide `fromSchemas` and `schemaPaths` (per file extension).
 */
export const slot = {
  templates: (name: string) => `${name}:templates`,
  resolver: (name: string) => `${name}:resolver`,
  macros: (name: string) => `${name}:macros`,
  printer: (name: string) => `${name}:printer`,
  visit: (name: string) => `${name}:visit`,
  walkedSchemas: (name: string) => `${name}:walkedSchemas`,
  provided: (name: string) => `kit:provide:${name}`,
  fromSchemas: 'kit:from:schemas',
  generatedPaths: 'kit:from:paths',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const
