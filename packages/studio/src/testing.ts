import { ast } from '@kubb/ast'
import { type Config, defineExtension, type Plugin } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import type { CacheStorage } from './cacheStorage.ts'

export const root = '/project'

/**
 * A project whose one plugin injects `src/gen/pet.ts`, named `plugin-barrel` so a build can resolve its package.
 * It writes nothing unless `projectRoot` names a real folder.
 */
export function projectConfig({
  content = 'export const pet = 1',
  projectRoot,
  fileName = 'pet.ts',
}: { content?: string; projectRoot?: string; fileName?: string } = {}): Config {
  const file = ast.factory.createFile({
    path: `${projectRoot ?? root}/src/gen/${fileName}`,
    baseName: fileName as `${string}.${string}`,
    sources: [ast.factory.createSource({ nodes: [ast.factory.createText(content)] })],
    imports: [],
    exports: [],
  })
  const plugin: Plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin-barrel' },
    setup: () => ({ files: [file] }),
  })()

  return {
    root: projectRoot ?? root,
    input: 'https://example.com/openapi.json',
    output: { path: 'src/gen', clean: false, write: Boolean(projectRoot) },
    adapter: createMockedAdapter(),
    plugins: [plugin],
  } as unknown as Config
}

/**
 * A cache that lives in memory, so a test never writes to `node_modules/.cache`. `keys` lists what it holds.
 */
export function memoryCache(): CacheStorage & { keys: () => Array<string> } {
  const items = new Map<string, string>()

  return {
    async readItem(key) {
      return items.get(key) ?? null
    },
    async writeItem(key, value) {
      items.set(key, value)
    },
    async empty(base) {
      for (const key of items.keys()) {
        if (key.startsWith(base)) items.delete(key)
      }
    },
    keys: () => [...items.keys()],
  }
}
