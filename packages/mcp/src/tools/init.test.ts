import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { callTool, useFakeKubbProject } from '../mocks/fakeKubb.ts'
import { initTool } from './init.ts'

const { root } = await useFakeKubbProject()

afterEach(async () => {
  await rm(join(root, 'kubb.config.ts'), { force: true })
})

describe('init tool', () => {
  it('writes kubb.config.ts with inputPath and outputPath', async () => {
    const { isError, text } = await callTool(initTool, { inputPath: './specs/pets.yaml', outputPath: './src/api' })
    const config = await readFile(join(root, 'kubb.config.ts'), 'utf8')

    expect(isError).toBe(false)
    expect(text).toContain('Created kubb.config.ts')
    expect(text).toContain('kubb_add')
    expect(config).toContain('./specs/pets.yaml')
    expect(config).toContain('./src/api')
  })

  it.each(['../outside', '/tmp/kubb-mcp-outside'])('refuses the outputPath %s, outside the working directory, and writes nothing', async (outputPath) => {
    const { isError, text } = await callTool(initTool, { outputPath })

    expect(isError).toBe(true)
    expect(text).toContain('Invalid outputPath')
    expect(existsSync(join(root, 'kubb.config.ts'))).toBe(false)
  })

  it.each(['../outside/spec.yaml', '/etc/hosts', 'git+https://example.com/api.git#main:openapi.yaml'])(
    'refuses the inputPath %s, and writes nothing',
    async (inputPath) => {
      const { isError, text } = await callTool(initTool, { inputPath })

      expect(isError).toBe(true)
      expect(text).toContain('Invalid inputPath')
      expect(existsSync(join(root, 'kubb.config.ts'))).toBe(false)
    },
  )

  it.each(['http://169.254.169.254/spec.yaml', 'http:/169.254.169.254/spec.yaml'])(
    'refuses the URL %s on a host that is not public, and writes nothing',
    async (inputPath) => {
      const { isError, text } = await callTool(initTool, { inputPath })

      expect(isError).toBe(true)
      expect(text).toContain('not a public address')
      expect(existsSync(join(root, 'kubb.config.ts'))).toBe(false)
    },
  )

  describe('with a local spec', () => {
    const outside = mkdtemp(join(tmpdir(), 'kubb-mcp-init-outside-'))
    const specWith = (ref: string) =>
      JSON.stringify({ openapi: '3.0.3', info: { title: 'Pets', version: '1.0.0' }, paths: {}, components: { schemas: { Pet: { $ref: ref } } } })

    afterAll(async () => rm(await outside, { recursive: true, force: true }))

    it.each([
      ['a $ref outside the working directory', async () => relative(root, join(await outside, 'secret.json'))],
      ['a $ref to a host that is not public', async () => 'http://169.254.169.254/latest/pet.json'],
    ])('refuses a spec with %s, and writes nothing', async (_label, ref) => {
      await writeFile(join(await outside, 'secret.json'), JSON.stringify({ type: 'string' }))
      await writeFile(join(root, 'leaky.json'), specWith(await ref()))

      const { isError, text } = await callTool(initTool, { inputPath: './leaky.json' })

      expect(isError).toBe(true)
      expect(text).toContain('Refused an external `$ref`')
      expect(existsSync(join(root, 'kubb.config.ts'))).toBe(false)
    })

    it('writes the config for a spec whose $ref stays inside the working directory', async () => {
      await writeFile(join(root, 'pet.json'), JSON.stringify({ type: 'string' }))
      await writeFile(join(root, 'pets.json'), specWith('./pet.json'))

      const { isError } = await callTool(initTool, { inputPath: './pets.json' })

      expect(isError).toBe(false)
      expect(await readFile(join(root, 'kubb.config.ts'), 'utf8')).toContain('./pets.json')
    })
  })

  it('returns an error, and keeps the file, when kubb.config.ts exists', async () => {
    const existing = 'export default {}\n'
    await writeFile(join(root, 'kubb.config.ts'), existing)

    const { isError, text } = await callTool(initTool, {})

    expect(isError).toBe(true)
    expect(text).toContain('already exists')
    expect(await readFile(join(root, 'kubb.config.ts'), 'utf8')).toBe(existing)
  })
})
