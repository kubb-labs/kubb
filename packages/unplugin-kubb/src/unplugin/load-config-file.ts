import { loadModule } from '@internals/utils'
import { loadConfigFile as loadWith, type LoadConfigFileOptions } from '@kubb/core/internal'

/**
 * Loads a Kubb config file and returns its configs as a list, each with an absolute `root` and a `plugins` list.
 * @throws {Diagnostics.Error} When the export is not a config object or a non-empty array of them.
 */
export function loadConfigFile<T extends { root?: string | undefined; plugins?: Array<unknown> | undefined }>(
  options: Omit<LoadConfigFileOptions, 'loadModule'>,
): Promise<[T, ...Array<T>]> {
  return loadWith<T>({ ...options, loadModule })
}
