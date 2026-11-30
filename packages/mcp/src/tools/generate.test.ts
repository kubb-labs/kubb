import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { ast } from '@kubb/ast'
import { defineExtension, type Plugin } from '@kubb/core'
import { createMockedAdapter } from '@kubb/core/mocks'
import { callTool } from '../mocks/fakeKubb.ts'
import { MAX_OUTPUT_CHARS } from '../utils.ts'
import { bindServer } from '../session.ts'
import { initTool } from './init.ts'
import { generateTool } from './generate.ts'

// The generate tool only loads a config that lives inside the current working directory,
// so the fixture dir is created under the package (cwd during the test run).
const dir = await mkdtemp(join(process.cwd(), 'kubb-mcp-generate-'))

type GenerateInput = { configPath?: string; inputPath?: string; outputPath?: string; logLevel?: string }
const run = (args: GenerateInput) => callTool(generateTool, { logLevel: 'silent', ...args })

// jiti resolves a fixture's `@kubb/adapter-oas` import to the package `dist`, which exists only after a build.
// The fixtures read this config from `globalThis` instead, so the adapter comes from source.
const missingInput = { root: '.', input: './does-not-exist.yaml', output: { path: './gen' }, adapter: adapterOas({ validate: false }), plugins: [] }
Object.assign(globalThis, { __kubbMcpTestConfig: missingInput })

afterAll(async () => {
  delete (globalThis as { __kubbMcpTestConfig?: unknown }).__kubbMcpTestConfig
  await rm(dir, { recursive: true, force: true })
})

/**
 * A config with one plugin that writes `pet.ts`, from `source`, which a test changes between runs. Each call writes
 * into a fresh output folder.
 */
async function writeSummaryConfig() {
  const pet = { source: 'export type Pet = { id: number }', configPath: join(dir, 'kubb.summary.config.ts') }
  const out = await mkdtemp(join(dir, 'summary-gen-'))
  const file = () =>
    ast.factory.createFile({
      path: join(out, 'pet.ts'),
      baseName: 'pet.ts',
      sources: [ast.factory.createSource({ nodes: [ast.factory.createText(pet.source)] })],
      imports: [],
      exports: [],
    })
  const plugin = defineExtension({ kind: 'plugin', meta: { name: 'plugin-pet' }, hooks: { 'kubb:plugin:setup': (ctx) => ctx.injectFile(file()) } })()
  await writeFile(join(dir, 'summary-spec.yaml'), 'openapi: 3.0.3\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\n')
  Object.assign(globalThis, {
    __kubbMcpSummaryConfig: {
      root: '.',
      input: join(dir, 'summary-spec.yaml'),
      output: { path: out },
      adapter: adapterOas({ validate: false }),
      plugins: [plugin as unknown as Plugin],
    },
  })
  await writeFile(pet.configPath, `export default globalThis.__kubbMcpSummaryConfig\n`)
  return pet
}

describe('generate tool', () => {
  it('returns a coded, structured diagnostic when the input file is missing', async () => {
    const configPath = join(dir, 'kubb.config.ts')
    await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)

    const { isError, text } = await run({ configPath })

    expect(isError).toBe(true)
    expect(text).toContain('KUBB_INPUT_NOT_FOUND')
    // The same diagnostic is included as a JSON payload, with a docs link for the code.
    const [json] = JSON.parse(text.slice(text.indexOf('```json\n') + 8, text.indexOf('\n```', text.indexOf('```json\n')))) as Array<unknown>
    expect(json).toMatchObject({
      code: 'KUBB_INPUT_NOT_FOUND',
      severity: 'error',
      docsUrl: expect.stringContaining('/diagnostics#kubb-input-not-found'),
    })
  })

  it('cuts a failure past the output cap and keeps the diagnostics first', async () => {
    const configPath = join(dir, 'kubb.long.config.ts')
    const failing = { ...missingInput, adapter: createMockedAdapter({ parse: async () => Promise.reject(new Error(`broken ${'x'.repeat(40_000)}`)) }) }
    Object.assign(globalThis, { __kubbMcpLongConfig: failing })
    await writeFile(configPath, `export default globalThis.__kubbMcpLongConfig\n`)

    const { isError, text } = await run({ configPath })

    expect(isError).toBe(true)
    expect(text.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS)
    expect(text).toMatch(/^Build failed:\n/)
    expect(text).toContain('[Output cut: showing the first')
  })

  it('generates the first entry of an array config', async () => {
    const configPath = join(dir, 'kubb.array.config.ts')
    await writeFile(configPath, `export default [globalThis.__kubbMcpTestConfig]\n`)

    const { isError, text } = await run({ configPath })

    expect(isError).toBe(true)
    expect(text).toContain('KUBB_INPUT_NOT_FOUND')
  })

  it.each([
    ['an output outside the working directory', { outputPath: '../../outside-gen' }, 'Invalid outputPath'],
    ['an absolute output outside the working directory', { outputPath: '/tmp/kubb-outside-gen' }, 'Invalid outputPath'],
    ['an input file outside the working directory', { inputPath: '../../secrets/spec.yaml' }, 'Invalid inputPath'],
    ['an absolute input outside the working directory', { inputPath: '/etc/hosts' }, 'Invalid inputPath'],
    ['a git input', { inputPath: 'git+https://example.com/api.git#main:openapi.yaml' }, 'Invalid inputPath'],
  ])('refuses %s before generating', async (_label, args, message) => {
    const configPath = join(dir, 'kubb.paths.config.ts')
    await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)

    const { isError, text } = await run({ configPath, ...args })

    expect(isError).toBe(true)
    expect(text).toContain(message)
  })

  it('refuses a config whose own output.path is outside the working directory', async () => {
    const configPath = join(dir, 'kubb.outside.config.ts')
    await writeFile(configPath, `export default { ...globalThis.__kubbMcpTestConfig, output: { path: '../../outside-gen', clean: true } }\n`)

    const { isError, text } = await run({ configPath })

    expect(isError).toBe(true)
    expect(text).toContain(`Invalid output.path in ${configPath}`)
  })

  it('resolves the output against the config root, as core does', async () => {
    const configPath = join(dir, 'kubb.root.config.ts')
    await writeFile(configPath, `export default { ...globalThis.__kubbMcpTestConfig, root: '../..' }\n`)

    const { isError, text } = await run({ configPath, outputPath: 'gen' })

    expect(isError).toBe(true)
    expect(text).toContain('Invalid outputPath')
  })

  it('refuses an output that a symlink inside the working directory points outside it', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    await symlink(outside, join(dir, 'linked'), 'dir')
    const configPath = join(dir, 'kubb.symlink.config.ts')
    await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)

    try {
      const { isError, text } = await run({ configPath, outputPath: 'linked/gen' })

      expect(isError).toBe(true)
      expect(text).toContain('Invalid outputPath')
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('refuses an output through a dangling symlink inside the working directory', async () => {
    await symlink(join(tmpdir(), 'kubb-mcp-missing-target'), join(dir, 'dangling'), 'dir')
    const configPath = join(dir, 'kubb.dangling.config.ts')
    await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)

    const { isError, text } = await run({ configPath, outputPath: 'dangling/gen' })

    expect(isError).toBe(true)
    expect(text).toContain('Invalid outputPath')
  })

  it.each(['http://169.254.169.254/latest/meta-data', 'http:/169.254.169.254/latest/meta-data'])(
    'accepts the URL input %s, and fetches it from public hosts only',
    async (inputPath) => {
      const configPath = join(dir, 'kubb.url.config.ts')
      await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)

      const { isError, text } = await run({ configPath, inputPath, outputPath: join(dir, 'gen') })

      expect(text).not.toContain('Invalid inputPath')
      expect(text).not.toContain('Invalid outputPath')
      expect(isError).toBe(true)
      expect(text).toContain('the host is not a public address')
    },
  )

  it.each([
    ['a $ref URL on a host that is not public', () => 'http://169.254.169.254/latest/meta-data/pet.json'],
    ['a $ref to a file outside the working directory', (outside: string) => relative(dir, join(outside, 'secret.json'))],
  ])('refuses %s in a local spec the AI client supplies', async (_label, ref) => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    await writeFile(join(outside, 'secret.json'), JSON.stringify({ type: 'string' }))
    const configPath = join(dir, 'kubb.ref.config.ts')
    await writeFile(configPath, `export default globalThis.__kubbMcpTestConfig\n`)
    const specPath = join(dir, 'with-ref.json')
    const spec = { openapi: '3.0.3', info: { title: 'Pets', version: '1.0.0' }, paths: {}, components: { schemas: { Leak: { $ref: ref(outside) } } } }
    await writeFile(specPath, JSON.stringify(spec))

    try {
      const { isError, text } = await run({ configPath, inputPath: specPath, outputPath: join(dir, 'gen') })

      expect(isError).toBe(true)
      expect(text).toContain('KUBB_ACCESS_REFUSED')
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('refuses a private URL that the config names as its input', async () => {
    const configPath = join(dir, 'kubb.private.config.ts')
    await writeFile(configPath, `export default { ...globalThis.__kubbMcpTestConfig, input: 'http://169.254.169.254/latest/spec.yaml' }\n`)

    const { isError, text } = await run({ configPath, outputPath: join(dir, 'gen') })

    expect(isError).toBe(true)
    expect(text).toContain('the host is not a public address')
  })

  it.each([
    ['refuses a config input whose $ref leaves the working directory', (outside: string) => relative(dir, join(outside, 'secret.json')), true],
    ['generates from a config input whose $ref stays inside the working directory', () => './pet.json', false],
  ])('%s', async (_label, ref, refused) => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    await writeFile(join(outside, 'secret.json'), JSON.stringify({ type: 'string' }))
    await writeFile(join(dir, 'pet.json'), JSON.stringify({ type: 'string' }))
    const spec = { openapi: '3.0.3', info: { title: 'Pets', version: '1.0.0' }, paths: {}, components: { schemas: { Pet: { $ref: ref(outside) } } } }
    await writeFile(join(dir, 'config-spec.json'), JSON.stringify(spec))
    const configPath = join(dir, 'kubb.spec.config.ts')
    await writeFile(configPath, `export default { ...globalThis.__kubbMcpTestConfig, input: ${JSON.stringify(join(dir, 'config-spec.json'))} }\n`)

    try {
      const { isError, text } = await run({ configPath, outputPath: join(dir, 'gen') })

      expect(isError).toBe(refused)
      expect(text.includes('KUBB_ACCESS_REFUSED')).toBe(refused)
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('answers with the summary kubb generate prints: the files a first run adds, then what the next run changes', async () => {
    const pet = await writeSummaryConfig()

    const first = await run({ configPath: pet.configPath })
    pet.source = 'export type Pet = { id: number; name: string }'
    const second = await run({ configPath: pet.configPath })

    expect(first.isError).toBe(false)
    expect(first.text).toMatch(/✓ Generated 1 file[\s\S]*1 added · \+1 −0/)
    expect(second.text).toMatch(/1 modified · \+1 −1/)
    // Not Claude Code, so no color codes.
    expect(second.text).not.toContain('\u001B[')
  })

  it('colors the summary for Claude Code, and reports a step per plugin and one for the write', async () => {
    const progress = vi.fn()
    bindServer({ progress, ctx: { sessionInfo: { clientInfo: { name: 'Claude Code', version: '1.0.0' } } } } as unknown as Parameters<typeof bindServer>[0])
    try {
      const { configPath } = await writeSummaryConfig()

      const { isError, text } = await run({ configPath })

      expect(isError).toBe(false)
      expect(text).toContain('\u001B[')
      expect(progress.mock.calls).toStrictEqual([
        [1, 2, expect.stringMatching(/^plugin-pet completed in \d+ms$/)],
        [2, 2, 'Writing 1 files'],
      ])
    } finally {
      bindServer(undefined as unknown as Parameters<typeof bindServer>[0])
    }
  })

  it('reads a $ref outside the working directory that the security of the config allows', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-shared-'))
    await writeFile(join(outside, 'pet.json'), JSON.stringify({ type: 'string' }))
    const spec = {
      openapi: '3.0.3',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { $ref: relative(dir, join(outside, 'pet.json')) } } },
    }
    await writeFile(join(dir, 'shared-spec.json'), JSON.stringify(spec))
    const configPath = join(dir, 'kubb.shared.config.ts')
    const config = `{ ...globalThis.__kubbMcpTestConfig, input: ${JSON.stringify(join(dir, 'shared-spec.json'))}, security: { read: { allow: [${JSON.stringify(outside)}] } } }`
    await writeFile(configPath, `export default ${config}\n`)

    try {
      const { isError } = await run({ configPath, outputPath: join(dir, 'gen') })

      expect(isError).toBe(false)
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('refuses a config input that kubb_init wrote and a symlink later leads outside the working directory', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    await writeFile(join(outside, 'secret.yaml'), 'openapi: 3.1.0\ninfo: { title: Secret, version: 1.0.0 }\npaths: {}\n')
    const configPath = join(dir, 'kubb.linked.config.ts')
    await writeFile(configPath, `export default { ...globalThis.__kubbMcpTestConfig, input: './linked-openapi.yaml' }\n`)
    await symlink(join(outside, 'secret.yaml'), join(dir, 'linked-openapi.yaml'))

    try {
      const { isError, text } = await run({ configPath, outputPath: join(dir, 'gen') })

      expect(isError).toBe(true)
      expect(text).toContain('Invalid inputPath')
    } finally {
      await rm(outside, { recursive: true, force: true })
    }
  })

  it('keeps the code and the config path when the config fails to load', async () => {
    const configPath = join(dir, 'kubb.broken.config.ts')
    await writeFile(configPath, `throw new Error('boom')\n`)

    const { isError, text } = await run({ configPath })

    expect(isError).toBe(true)
    expect(text).toContain(`Failed to load config ${configPath}`)
    expect(text).toContain('error KUBB_UNKNOWN: boom')
    expect(text).toContain('"stack"')
  })
})

describe('kubb_init then kubb_generate', () => {
  // `kubb_init` writes `import { defineConfig } from 'kubb/config'`, so the project gets a stand-in for that import.
  async function initProject(): Promise<string> {
    const project = await mkdtemp(join(tmpdir(), 'kubb-mcp-init-generate-'))
    const kubb = join(project, 'node_modules', 'kubb')
    await mkdir(kubb, { recursive: true })
    await writeFile(join(kubb, 'package.json'), JSON.stringify({ name: 'kubb', type: 'module', exports: { './config': './config.js' } }))
    await writeFile(join(kubb, 'config.js'), 'export const defineConfig = (config) => config\n')
    return project
  }

  it.each([
    ['refuses a missing spec that a symlink later leads outside the working directory', true],
    ['accepts a missing spec that a symlink later leads to a file inside it', false],
  ])('%s', async (_label, leaves) => {
    const project = await initProject()
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    using _cwd = vi.spyOn(process, 'cwd').mockReturnValue(project)
    try {
      const init = await callTool(initTool, {})
      const target = join(leaves ? outside : project, 'spec.yaml')
      await writeFile(target, 'openapi: 3.1.0\ninfo: { title: Pets, version: 1.0.0 }\npaths: {}\n')
      await symlink(target, join(project, 'openapi.yaml'))

      const { isError, text } = await run({})

      expect(init.isError).toBe(false)
      expect(isError).toBe(leaves)
      expect(text.includes('Invalid inputPath')).toBe(leaves)
    } finally {
      await rm(project, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})
