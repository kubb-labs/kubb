import { resolve } from 'node:path'
import type { Config } from './types.ts'

/**
 * The absolute `output.path` of a config, resolved against its `root`.
 */
export function resolveOutputDir(config: Pick<Config, 'root' | 'output'>): string {
  return resolve(config.root, config.output.path)
}

/**
 * The absolute `shared.path` of a config, resolved against its `root`. `undefined` without `shared`.
 */
export function getSharedDir(config: Pick<Config, 'root' | 'shared'>): string | undefined {
  return config.shared ? resolve(config.root, config.shared.path) : undefined
}
