import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createCompiler, resolveConfig } from '@farmfe/core'
import { ast } from '@kubb/ast'
import { createMockedAdapter } from '@kubb/core/testing'
import { defineExtension, type UserConfig } from '@kubb/core'
import { rspack } from '@rspack/core'
import { build as esbuild } from 'esbuild'
import { rolldown } from 'rolldown'
import { rollup } from 'rollup'
import { createServer, build as vite } from 'vite'
import webpack from 'webpack'
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import esbuildPlugin from './esbuild.ts'
import farmPlugin from './farm.ts'
import rolldownPlugin from './rolldown.ts'
import rollupPlugin from './rollup.ts'
import rspackPlugin from './rspack.ts'
import { createSchemaPlugin, schemaAdapter } from './unplugin/testing.ts'
import type { UnpluginKubbOptions } from './unplugin/unplugin-factory.ts'
import vitePlugin from './vite.ts'
import webpackPlugin from './webpack.ts'

type BuildParams = {
  options: UnpluginKubbOptions
  root: string
  entry: string
}

type Bundler = {
  name: string
  /** Builds `entry` and returns the code of the bundle. */
  build: (params: BuildParams) => Promise<string>
}

type Compiler = {
  run(callback: (error: Error | null, stats?: { hasErrors(): boolean; toString(preset: 'errors-only'): string }) => void): void
  close(callback: () => void): void
}

/**
 * Runs a webpack-compatible compiler once and rejects on fatal or compilation errors.
 */
function compile(compiler: Compiler): Promise<void> {
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close(() => {
        const failure = error ?? (stats?.hasErrors() ? new Error(stats.toString('errors-only')) : null)
        if (failure) {
          reject(failure)
          return
        }

        resolve()
      })
    })
  })
}

const bundlers: Array<Bundler> = [
  {
    name: 'vite',
    async build({ options, root, entry }) {
      const result = await vite({
        root,
        configFile: false,
        logLevel: 'silent',
        build: { write: false, lib: { entry, formats: ['es'], fileName: 'index' } },
        plugins: [vitePlugin(options)],
      })

      return [result]
        .flat()
        .flatMap((bundle) => ('output' in bundle ? bundle.output : []))
        .map((chunk) => ('code' in chunk ? chunk.code : ''))
        .join('\n')
    },
  },
  {
    name: 'rollup',
    async build({ options, entry }) {
      const bundle = await rollup({ input: entry, plugins: [rollupPlugin(options)] })
      try {
        const { output } = await bundle.generate({})

        return output[0].code
      } finally {
        await bundle.close()
      }
    },
  },
  {
    name: 'rolldown',
    async build({ options, entry }) {
      const bundle = await rolldown({ input: entry, plugins: [rolldownPlugin(options)] })
      try {
        const { output } = await bundle.generate()

        return output[0].code
      } finally {
        await bundle.close()
      }
    },
  },
  {
    name: 'esbuild',
    async build({ options, entry }) {
      const { outputFiles } = await esbuild({ entryPoints: [entry], bundle: true, write: false, logLevel: 'silent', plugins: [esbuildPlugin(options)] })

      return outputFiles.map((file) => file.text).join('\n')
    },
  },
  {
    name: 'webpack',
    async build({ options, root, entry }) {
      await compile(
        webpack({
          mode: 'production',
          context: root,
          entry,
          output: { path: path.join(root, 'dist/webpack'), filename: path.basename(entry) },
          plugins: [webpackPlugin(options)],
        }),
      )

      // Named after the entry, so the output of an earlier test cannot stand in for this one.
      return fs.readFile(path.join(root, 'dist/webpack', path.basename(entry)), 'utf8')
    },
  },
  {
    name: 'rspack',
    async build({ options, root, entry }) {
      await compile(
        rspack({
          mode: 'production',
          context: root,
          entry,
          output: { path: path.join(root, 'dist/rspack'), filename: path.basename(entry) },
          plugins: [rspackPlugin(options)],
        }),
      )

      // Named after the entry, so the output of an earlier test cannot stand in for this one.
      return fs.readFile(path.join(root, 'dist/rspack', path.basename(entry)), 'utf8')
    },
  },
  {
    // Farm's `build` exits the process on failure, so drive its compiler directly.
    name: 'farm',
    async build({ options, root, entry }) {
      const config = await resolveConfig(
        {
          root,
          compilation: { input: { index: entry }, output: { path: 'dist/farm', targetEnv: 'node' }, persistentCache: false },
          plugins: [farmPlugin(options)],
        },
        'build',
        'production',
      )
      const compiler = createCompiler(config)
      await compiler.compile()

      return Object.values(compiler.resources())
        .map((resource) => resource.toString())
        .join('\n')
    },
  },
]

function createConfig({ root }: { root: string }): UserConfig {
  const plugin = defineExtension({
    kind: 'plugin',
    meta: { name: 'plugin' },
    setup() {
      return {
        files: [
          ast.factory.createFile({
            path: path.join(root, 'gen/pet.ts'),
            baseName: 'pet.ts',
            sources: [ast.factory.createSource({ nodes: [ast.factory.createText('export type Pet = { id: number }')] })],
          }),
        ],
      }
    },
  })()

  return {
    root,
    input: 'https://example.com/openapi.json',
    output: { path: './gen' },
    adapter: createMockedAdapter(),
    plugins: [plugin],
  }
}

describe('vite dev server', () => {
  test('generates the files when it starts', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    onTestFinished(() => fs.rm(root, { recursive: true, force: true }))

    const server = await createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      server: { middlewareMode: true },
      plugins: [vitePlugin({ config: createConfig({ root }) })],
    })
    await server.close()

    expect(await fs.readdir(path.join(root, 'gen'))).toStrictEqual(['pet.ts'])
  })
})

/** The `{ id: 1 }` that `createSchemaPlugin` exports, minified or not. */
const generatedValue = /\bid:\s*1\b/g

/** The value of the `A` member of the enum that `createSchemaPlugin` exports. */
const enumValue = /["']a["']/

describe.each(bundlers)('$name', ({ build }) => {
  let root = ''
  let entry = ''

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'unplugin-kubb-'))
    entry = path.join(root, 'index.js')
    await fs.writeFile(entry, 'export const value = 1\n')
  })

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  test('generates the files during a build', async () => {
    await build({ options: { config: createConfig({ root }) }, root, entry })

    expect(await fs.readdir(path.join(root, 'gen'))).toStrictEqual(['pet.ts'])
    expect(await fs.readFile(path.join(root, 'gen/pet.ts'), 'utf8')).toContain('export type Pet')
  })

  test('loads an imported spec as a module of every plugin output', async () => {
    // Parsed as JavaScript, this YAML is a syntax error, so the build only passes when the loader ran.
    await fs.writeFile(path.join(root, 'pet.openapi.yaml'), 'openapi: 3.0.0\n')
    const importEntry = path.join(root, 'import.js')
    // Plugin a's type is erased, so import a value from each plugin to prove both reached the module, and an enum to prove it compiles to a value.
    // Webpack and Rspack drop an unused export of the entry, so keep the values with a side effect.
    await fs.writeFile(importEntry, "import { a_PetKind, a_PetValue, b_Pet } from './pet.openapi.yaml'\nglobalThis.pets = [a_PetValue, b_Pet, a_PetKind.A]\n")
    const config: UserConfig = { output: { path: './gen' }, adapter: schemaAdapter, plugins: [createSchemaPlugin('a'), createSchemaPlugin('b', 'a')] }

    const code = await build({ options: { config }, root, entry: importEntry })

    // An empty module still builds under webpack and Rspack, so check that the value of each plugin and the enum reached the bundle.
    expect(code.match(generatedValue)?.length).toBeGreaterThanOrEqual(2)
    expect(code).toMatch(enumValue)
  })

  test('loads an imported JSON spec that is the input of a config', async () => {
    await fs.writeFile(path.join(root, 'my-api.json'), '{ "openapi": "3.0.0" }\n')
    const importEntry = path.join(root, 'import-input.js')
    await fs.writeFile(importEntry, "import { a_PetValue } from './my-api.json'\nglobalThis.pets = [a_PetValue]\n")
    const config: UserConfig = { root, input: './my-api.json', output: { path: './gen' }, adapter: schemaAdapter, plugins: [createSchemaPlugin('a')] }

    await expect(build({ options: { config }, root, entry: importEntry })).resolves.toMatch(generatedValue)
  })

  test('fails an import of a spec that no config applies to', async () => {
    await fs.writeFile(path.join(root, 'pet.openapi.yaml'), 'openapi: 3.0.0\n')
    const importEntry = path.join(root, 'import-other.js')
    await fs.writeFile(importEntry, "export { a_PetValue } from './pet.openapi.yaml'\n")
    const config: UserConfig = { ...createConfig({ root }), input: './other.openapi.yaml' }

    await expect(build({ options: { config }, root, entry: importEntry })).rejects.toThrow('No Kubb config applies')
  })
})
