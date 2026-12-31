import { ast } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/mocks'
import type { Output, Plugin } from '@kubb/core'
import { defineExtension, defineTemplate } from '@kubb/kit'

/**
 * A plugin that writes `<prefix>_<schema>` per schema into a file per schema, and, with
 * `importFrom`, imports the matching name from that plugin's file, the way plugin-zod imports
 * plugin-ts types.
 */
export function createSchemaPlugin(prefix: string, importFrom?: string): Plugin {
  return defineExtension({
    kind: 'plugin',
    meta: { name: `plugin-${prefix}` },
    setup: (options: { output?: { path: string } }) => ({
      options: { output: options.output ?? { path: prefix } },
      templates: [
        defineTemplate({
          kind: 'Schema',
          render(node, { resolver, root, options: resolvedOptions, getPlugin, getResolver }) {
            const file = resolver.file({ name: node.name ?? 'unknown', extname: '.ts', root, output: (resolvedOptions as { output: Output }).output })
            const source = importFrom
              ? `export const ${prefix}_${node.name}: ${importFrom}_${node.name} = { id: 1 }`
              : `export type ${prefix}_${node.name} = { id: number }\nexport const ${prefix}_${node.name}Value = { id: 1 }\nexport enum ${prefix}_${node.name}Kind { A = 'a' }`
            const importedOptions = importFrom ? (getPlugin(`plugin-${importFrom}`)?.options as { output: Output } | undefined) : undefined

            return [
              ast.factory.createFile({
                path: file.path,
                baseName: file.baseName,
                sources: [ast.factory.createSource({ nodes: [ast.factory.createText(source)] })],
                imports: importedOptions
                  ? [
                      ast.factory.createImport({
                        names: [{ name: `${importFrom}_${node.name}`, space: 'type' }],
                        path: getResolver(`plugin-${importFrom}`).file({ name: node.name ?? 'unknown', extname: '.ts', root, output: importedOptions.output })
                          .path,
                        root: file.path,
                      }),
                    ]
                  : [],
              }),
            ]
          },
        }),
      ],
    }),
  })()
}

export const schemaAdapter = createMockedAdapter({
  parse: async () => ({
    node: ast.factory.createInput({
      schemas: [
        ast.factory.createSchema({ type: 'object', name: 'Pet', properties: [] }),
        ast.factory.createSchema({ type: 'object', name: 'Tag', properties: [] }),
      ],
    }),
    document: null,
  }),
})
