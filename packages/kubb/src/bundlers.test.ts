import { expect, test } from 'vitest'
import astro from './astro.ts'
import esbuild from './esbuild.ts'
import farm from './farm.ts'
import rolldown from './rolldown.ts'
import rollup from './rollup.ts'
import rspack from './rspack.ts'
import vite from './vite.ts'
import webpack from './webpack.ts'

const names = (plugins: unknown) => [plugins].flat().map((plugin) => (plugin as { name: string }).name)

test.each([
  ['vite', vite],
  ['rollup', rollup],
  ['rolldown', rolldown],
])('kubb/%s generates and loads imported specs', (_name, plugin) => {
  expect(names(plugin())).toStrictEqual(['unplugin-kubb', 'unplugin-kubb:import'])
})

test('each other bundler gets the plugin in its own shape', () => {
  expect(esbuild()).toMatchObject({ setup: expect.any(Function) })
  expect(names(farm())).toStrictEqual(['unplugin-kubb', 'unplugin-kubb:import'])
  expect(webpack()).toMatchObject({ apply: expect.any(Function) })
  expect(rspack()).toMatchObject({ apply: expect.any(Function) })
})

test('kubb/astro adds the Vite plugin', () => {
  const added: Array<unknown> = []
  astro().hooks['astro:config:setup']({ updateConfig: ({ vite: { plugins } }) => added.push(...plugins) })

  expect(names(added.flat())).toStrictEqual(['unplugin-kubb', 'unplugin-kubb:import'])
})
