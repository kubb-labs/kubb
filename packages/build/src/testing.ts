import { gunzipSync } from 'node:zlib'
import { ast } from '@kubb/ast'
import { type Config, defineExtension, fsStorage, memoryStorage, type Plugin } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'

export const root = '/project'

/**
 * A project whose one plugin injects `src/gen/pet.ts`, named `plugin-barrel` so a build can resolve its package.
 * It generates in memory unless `projectRoot` names a real folder.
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
    hooks: {
      'kubb:plugin:setup'(ctx) {
        ctx.injectFile(file)
      },
    },
  })()

  return {
    root: projectRoot ?? root,
    input: 'https://example.com/openapi.json',
    output: { path: 'src/gen', clean: false },
    parsers: [],
    reporters: [],
    adapter: createMockedAdapter(),
    plugins: [plugin],
    storage: projectRoot ? fsStorage() : memoryStorage(),
  } as unknown as Config
}

/**
 * Reads back the path (USTAR `prefix` + `name`) and content of every entry in a tarball.
 */
export function readTarEntries(tar: Buffer): Array<{ path: string; content: string }> {
  const entries: Array<{ path: string; content: string }> = []
  let offset = 0

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((byte) => byte === 0)) break

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
    const size = Number.parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim(), 8)
    offset += 512

    entries.push({ path: prefix ? `${prefix}/${name}` : name, content: tar.subarray(offset, offset + size).toString('utf8') })
    offset += Math.ceil(size / 512) * 512
  }

  return entries
}

export type Manifest = {
  name: string
  version: string
  peerDependencies: Record<string, string>
  type: string
  main?: string
  module?: string
  exports: Record<string, { import: string; require: string }>
}

export function readManifest(bytes: Buffer): Manifest {
  const entry = readTarEntries(gunzipSync(bytes)).find(({ path }) => path === 'package/package.json')
  if (!entry) throw new Error('Tarball has no package/package.json')

  return JSON.parse(entry.content) as Manifest
}
