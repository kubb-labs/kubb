import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { callTool } from '../mocks/fakeKubb.ts'
import { validateTool } from './validate.ts'

// The validate tool only reads a spec inside the current working directory, so the fixture dir is created under the package.
const dir = await mkdtemp(join(process.cwd(), 'kubb-mcp-validate-'))

const validSpec = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1.0.0' },
  paths: {},
  components: { schemas: { Pet: { type: 'object', properties: { id: { type: 'string' } } } } },
})

const run = (inputPath: string) => callTool(validateTool, { inputPath })

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('validate tool', () => {
  it('reports success for a valid spec', async () => {
    const path = join(dir, 'valid.json')
    await writeFile(path, validSpec)

    const { isError, text } = await run(path)

    expect(isError).toBe(false)
    expect(text).toContain('Validation successful')
  })

  it('refuses a $ref to a local file outside the working directory', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'kubb-mcp-outside-'))
    await writeFile(join(outside, 'secret.json'), JSON.stringify({ type: 'string' }))
    const spec = JSON.parse(validSpec) as { components: { schemas: Record<string, unknown> } }
    spec.components.schemas.Secret = { $ref: join(outside, 'secret.json') }
    const path = join(dir, 'with-ref.json')
    await writeFile(path, JSON.stringify(spec))

    const { isError, text } = await run(path)

    await rm(outside, { recursive: true, force: true })
    expect(isError).toBe(true)
    expect(text).toContain('KUBB_REF_NOT_FOUND')
  })

  it.each([
    ['an absolute path outside the working directory', '/etc/hosts'],
    ['a relative path that leaves the working directory', '../../secrets/spec.yaml'],
    ['a git input', 'git+https://example.com/api.git#main:openapi.yaml'],
  ])('refuses %s before reading it', async (_label, inputPath) => {
    const { isError, text } = await run(inputPath)

    expect(isError).toBe(true)
    expect(text).toContain('Invalid inputPath')
  })

  it.each(['http://169.254.169.254/latest/meta-data', 'http:/169.254.169.254/latest/meta-data'])(
    'refuses %s on a host that is not public without fetching it',
    async (url) => {
      const { isError, text } = await run(url)

      expect(isError).toBe(true)
      expect(text).toContain('KUBB_INPUT_UNREACHABLE')
      expect(text).toContain('169.254.169.254 is not a public address')
    },
  )

  it('returns a coded diagnostic for a missing spec file', async () => {
    const { isError, text } = await run(join(dir, 'does-not-exist.yaml'))

    expect(isError).toBe(true)
    expect(text).toContain('KUBB_INPUT_NOT_FOUND')
    // The serialized diagnostic is included as a JSON payload the assistant can parse.
    const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    expect(json).toMatchObject({
      code: 'KUBB_INPUT_NOT_FOUND',
      severity: 'error',
      docsUrl: expect.stringContaining('/diagnostics#kubb-input-not-found'),
    })
  })
})
