import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFreshStamp } from './check.ts'
import { localImports, prepareStamp, traceConfigLoad, writeStamp } from './record.ts'

describe('stamp record', () => {
  let cwd: string
  const argv = ['generate']

  beforeEach(async () => {
    cwd = await realpath(await mkdtemp(join(tmpdir(), 'kubb-stamp-')))
    await mkdir(join(cwd, 'node_modules'))
  })

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true })
  })

  describe('traceConfigLoad', () => {
    it('records the environment variables the load read, without their values', async () => {
      process.env['KUBB_STAMP_TEST'] = 'secret-value'
      try {
        const { result, trace } = await traceConfigLoad(async () => [process.env['KUBB_STAMP_TEST'], 'KUBB_STAMP_UNSET' in process.env])

        expect(result).toStrictEqual(['secret-value', false])
        expect(trace?.env.map(([name]) => name)).toStrictEqual(['KUBB_STAMP_TEST', 'KUBB_STAMP_UNSET'])
        expect(trace?.env[1]?.[1]).toBeNull()
        expect(JSON.stringify(trace)).not.toContain('secret-value')
        expect(trace?.listedEnv).toBe(false)
      } finally {
        delete process.env['KUBB_STAMP_TEST']
      }
    })

    it('notes a load that lists the environment', async () => {
      const { trace } = await traceConfigLoad(async () => Object.keys(process.env))

      expect(trace?.listedEnv).toBe(true)
    })

    it('sees a variable read through the named export of node:process', async () => {
      const file = join(cwd, 'named.mjs')
      await writeFile(file, `import { env } from 'node:process'\nexport default env.KUBB_STAMP_NAMED\n`)

      const { trace } = await traceConfigLoad(() => import(pathToFileURL(file).href))

      expect(trace?.env.map(([name]) => name)).toContain('KUBB_STAMP_NAMED')
    })

    it('records the local files Node imports and puts the environment back', async () => {
      const env = process.env
      const helper = join(cwd, 'helper.cjs')
      const file = join(cwd, 'kubb.config.cjs')
      await writeFile(helper, 'exports.name = "pets"\n')
      await writeFile(file, `module.exports = { name: require('./helper.cjs').name }\n`)

      // Vitest runs `import()` through its own module runner, so the test loads the config with Node's `require`.
      const { trace } = await traceConfigLoad(async () => createRequire(import.meta.url)(file))

      expect(trace?.files).toStrictEqual(expect.arrayContaining([file, helper]))
      expect(process.env).toBe(env)
    })

    it('puts the environment back when the load throws', async () => {
      const env = process.env

      await expect(
        traceConfigLoad(async () => {
          throw new Error('boom')
        }),
      ).rejects.toThrow('boom')
      expect(process.env).toBe(env)
    })
  })

  describe('localImports', () => {
    it('follows relative imports, also when a .js specifier names a TypeScript file', async () => {
      await mkdir(join(cwd, 'generators'))
      const config = join(cwd, 'kubb.config.ts')
      const client = join(cwd, 'generators', 'client.tsx')
      const shared = join(cwd, 'generators', 'shared.ts')
      const index = join(cwd, 'generators', 'index.ts')
      await writeFile(config, `import { client } from './generators/client.js'\nimport all from './generators'\nimport { pluginTs } from '@kubb/plugin-ts'\n`)
      await writeFile(client, `export { shared } from './shared'\nconst lazy = () => import('./missing')\n`)
      await writeFile(shared, `export const shared = 1\n`)
      await writeFile(index, `export default {}\n`)

      expect(localImports(config).sort()).toStrictEqual([client, index, shared, config].sort())
    })

    it('ends on files that import each other', async () => {
      const a = join(cwd, 'a.ts')
      const b = join(cwd, 'b.ts')
      await writeFile(a, `import './b'\n`)
      await writeFile(b, `import './a'\n`)

      expect(localImports(a)).toStrictEqual([a, b])
    })
  })

  describe('prepareStamp', () => {
    const trace = { files: [], env: [], listedEnv: false }

    async function writeProject(): Promise<{ configPath: string; spec: string; output: string }> {
      const configPath = join(cwd, 'kubb.config.ts')
      const spec = join(cwd, 'petStore.yaml')
      const output = join(cwd, 'src', 'gen', 'models', 'Pet.ts')
      await mkdir(join(cwd, 'src', 'gen', 'models'), { recursive: true })
      await writeFile(configPath, 'export default {}\n')
      await writeFile(spec, 'openapi: 3.0.0\n')
      await writeFile(output, 'export type Pet = {}\n')
      await writeFile(join(cwd, 'package.json'), '{}\n')
      await writeFile(join(cwd, 'pnpm-workspace.yaml'), 'packages: []\n')
      await writeFile(
        join(cwd, 'kubb-lock.json'),
        JSON.stringify({ inputs: { pets: { hash: 'x', sources: ['petStore.yaml'] } }, files: { 'src/gen/models/Pet.ts': { source: 'a', output: 'b' } } }),
      )
      return { configPath, spec, output }
    }

    it('gives no stamp without kubb-lock.json', async () => {
      const configPath = join(cwd, 'kubb.config.ts')
      await writeFile(configPath, 'export default {}\n')

      expect(prepareStamp({ cwd, configPath, searched: false, roots: [cwd], trace, message: null })).toBeUndefined()
    })

    it('records the config, the lockfile, the spec, the output, its folders and the install files', async () => {
      const { configPath, spec, output } = await writeProject()

      const stamp = prepareStamp({ cwd, configPath, searched: false, roots: [cwd], trace, message: 'up to date' })

      expect(stamp?.files.map(([path]) => path)).toStrictEqual(
        expect.arrayContaining([
          configPath,
          join(cwd, 'kubb-lock.json'),
          spec,
          output,
          join(cwd, 'src', 'gen', 'models'),
          join(cwd, 'src', 'gen'),
          join(cwd, 'src'),
          join(cwd, 'package.json'),
        ]),
      )
      expect(stamp?.absent).toContain(join(cwd, 'pnpm-lock.yaml'))
      expect(stamp?.message).toBe('up to date')
    })

    it('records the config files that would load before a config that was searched for', async () => {
      const { configPath } = await writeProject()

      const stamp = prepareStamp({ cwd, configPath, searched: true, roots: [cwd], trace, message: null })

      expect(stamp?.absent).toContain(join(cwd, '.kubbrc.ts'))
      expect(stamp?.absent).not.toContain(configPath)
    })

    it('writes a stamp the next run matches until an output file or its folder changes', async () => {
      const { configPath, output } = await writeProject()
      const stamp = prepareStamp({ cwd, configPath, searched: true, roots: [cwd], trace, message: 'up to date' })!

      writeStamp({ cwd, argv, stamp })

      expect(readFreshStamp({ cwd, argv, env: {} })?.message).toBe('up to date')

      await writeFile(join(cwd, 'src', 'gen', 'models', 'Stray.ts'), 'export {}\n')

      expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()

      await rm(join(cwd, 'src', 'gen', 'models', 'Stray.ts'))
      writeStamp({ cwd, argv, stamp: prepareStamp({ cwd, configPath, searched: true, roots: [cwd], trace, message: 'up to date' })! })
      await writeFile(output, 'export type Pet = { id: number }\n')

      expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
    })
  })
})
