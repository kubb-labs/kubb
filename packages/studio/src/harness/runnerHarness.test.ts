import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { adapterOas } from '@kubb/adapter-oas'
import { Diagnostics } from '@kubb/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runnerHarness } from './runnerHarness.ts'

type Options = Parameters<typeof runnerHarness>[0]

const input = (value: string) => ({ root: '/project', input: value })
const project: Options = { runnerType: 'user', root: '/project', configs: [] }
const managed: Options = { ...project, runnerType: 'managed' }

describe('runnerHarness', () => {
  // A refusal has the code; an allowed path that does not exist fails as a missing file.
  const reads = (options: Options, file: string) =>
    runnerHarness(options)
      .read(file)
      .then(
        () => true,
        (error: unknown) => !(error instanceof Diagnostics.Error),
      )

  it.each<[string, Options, Record<string, boolean>]>([
    ['a project runner to its root', project, { '/project/pet.yaml': true, '/specs/pet.yaml': false }],
    [
      'a project runner to the folder of every file input too',
      { ...project, configs: [input('../specs/openapi.yaml'), input('/shared/openapi.yaml')] },
      { '/specs/pet.yaml': true, '/shared/pet.yaml': true, '/other/pet.yaml': false },
    ],
    ['a managed runner to no file', { ...managed, configs: [input('./openapi.yaml')] }, { '/project/pet.yaml': false }],
    [
      'a managed runner to its checkouts alone',
      { ...managed, checkoutDirs: ['/a', '/b'] },
      { '/a/pet.yaml': true, '/b/pet.yaml': true, '/project/pet.yaml': false },
    ],
  ])('limits %s', async (_label, options, expected) => {
    for (const [file, allowed] of Object.entries(expected)) {
      await expect(reads(options, file), file).resolves.toBe(allowed)
    }
  })

  it.each<[string, Options, Record<string, boolean>]>([
    ['a project runner on public hosts', project, { 'https://example.com/pet.yaml': true, 'http://10.0.0.5/pet.yaml': false }],
    [
      'a project runner on the host and port of its URL input too',
      { ...project, configs: [input('http://10.0.0.5:3000/openapi.yaml')] },
      { 'http://10.0.0.5:3000/schemas/pet.yaml': true, 'http://10.0.0.5:9000/admin.json': false, 'http://10.0.0.6:3000/pet.yaml': false },
    ],
    [
      'a project runner on the host of its git input too',
      { ...project, configs: [input('git+https://10.0.0.5/api.git#main:openapi.yaml')] },
      { 'https://10.0.0.5/api.git': true, 'https://10.0.0.6/api.git': false },
    ],
    [
      'a managed runner on public hosts, whatever its input',
      { ...managed, configs: [input('http://10.0.0.5/openapi.yaml')] },
      { 'http://10.0.0.5/pet.yaml': false },
    ],
  ])('keeps %s', (_label, options, expected) => {
    const harness = runnerHarness(options)

    for (const [url, allowed] of Object.entries(expected)) expect(harness.allows(url), url).toBe(allowed)
  })
})

describe('runnerHarness with adapterOas', () => {
  let dir: string
  const parse = ({ runnerType, ref }: { runnerType: Options['runnerType']; ref: string }) => {
    const root = path.join(dir, 'project')
    const spec = { openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Pet: { $ref: ref } } } }
    const harness = runnerHarness({ runnerType, root, configs: [{ root, input: './openapi.yaml' }] })

    return adapterOas({ validate: false }).parse({ type: 'data', data: spec, root }, { harness })
  }

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'kubb-runner-harness-'))
    await mkdir(path.join(dir, 'project'))
    await writeFile(path.join(dir, 'outside.yaml'), 'type: object')
    await writeFile(path.join(dir, 'project/pet.yaml'), 'type: object')
    await writeFile(path.join(dir, 'project/secrets.yaml'), 'type: object')
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('follows a $ref inside the project on a project runner', async () => {
    const { node } = await parse({ runnerType: 'user', ref: './pet.yaml' })

    expect(node.schemas).toMatchObject([{ name: 'Pet', type: 'object' }])
  })

  it.each<[string, Options['runnerType'], string]>([
    ['a file outside the project', 'user', '../outside.yaml'],
    ['a secret file', 'user', './secrets.yaml'],
    ['a private host', 'user', 'http://169.254.169.254/latest/meta-data.yaml'],
    ['a local file on a managed runner', 'managed', './pet.yaml'],
  ])('refuses a $ref to %s', async (_label, runnerType, ref) => {
    await expect(parse({ runnerType, ref })).rejects.toMatchObject({ diagnostic: { code: 'KUBB_ACCESS_REFUSED' } })
  })
})
