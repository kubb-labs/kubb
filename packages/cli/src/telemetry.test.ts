import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import process from 'node:process'
import { runInNewContext } from 'node:vm'
import { Diagnostics, Harness } from '@kubb/core'
import { getAgentProfile } from 'gunshi/agent'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildOtlpPayload, getProjectId, isDisabled, SENDER_SCRIPT, sendTelemetry, toOptionShape, toPointerShape, toRemoteSlug, trackRun } from './telemetry.ts'
import type { OtlpPayloadOptions } from './telemetry.ts'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))
// Detection reads the environment once, at import, so the tests set the agent through the mock.
vi.mock('gunshi/agent', () => ({ getAgentProfile: vi.fn(() => ({ isAgent: false })) }))

afterEach(() => {
  vi.mocked(spawn).mockReset()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** A successful `generate` run, so a payload assertion only states what it varies. */
function payload(overrides: Partial<OtlpPayloadOptions> = {}) {
  return buildOtlpPayload({ command: 'generate', duration: 1000, filesCreated: 5, status: 'success', ...overrides })
}

function getSpan(overrides: Partial<OtlpPayloadOptions> = {}) {
  return payload(overrides).resourceSpans[0]!.scopeSpans[0]!.spans[0]!
}

describe('isDisabled', () => {
  it('returns true when the telemetry host cannot be reached at all', () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    using _ = vi.spyOn(Harness.prototype, 'allows').mockReturnValue(false)

    expect(isDisabled()).toBe(true)
  })

  it.each([
    ['DO_NOT_TRACK', '1'],
    ['DO_NOT_TRACK', 'true'],
    ['KUBB_DISABLE_TELEMETRY', '1'],
    ['KUBB_DISABLE_TELEMETRY', 'true'],
  ])('returns true when %s=%s', (name, value) => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    vi.stubEnv(name, value)

    expect(isDisabled()).toBe(true)
  })

  it('returns false when neither variable is set', () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')

    expect(isDisabled()).toBe(false)
  })
})

describe('buildOtlpPayload', () => {
  it.each([
    { profile: { isAgent: true, name: 'claude' }, expected: [{ key: 'kubb.agent', value: { stringValue: 'claude' } }] },
    { profile: { isAgent: true, name: 'codex' }, expected: [{ key: 'kubb.agent', value: { stringValue: 'codex' } }] },
    { profile: { isAgent: false }, expected: [] },
  ])('reports the AI coding agent that ran the command as kubb.agent: $profile.name', ({ profile, expected }) => {
    vi.mocked(getAgentProfile).mockReturnValueOnce(profile)

    expect(getSpan().attributes.filter((attribute) => attribute.key === 'kubb.agent')).toStrictEqual(expected)
  })

  it.each([
    [true, true],
    [undefined, false],
  ])('reports kubb.tty when stdin.isTTY is %s', (isTTY, expected) => {
    const original = process.stdin.isTTY
    process.stdin.isTTY = isTTY as true
    const attribute = getSpan().attributes.find((attribute) => attribute.key === 'kubb.tty')
    process.stdin.isTTY = original

    expect(attribute).toStrictEqual({ key: 'kubb.tty', value: { boolValue: expected } })
  })

  it.each([
    ['plugin-zod', 'plugin-ts', 'plugin-ts'],
    ['plugin-ts', 'plugin-zod'],
  ])('exposes the same plugin filters regardless of order or duplicates: %j', (...names) => {
    const span = getSpan({ plugins: names.map((name) => ({ name, options: {} })) })
    const filters = span.attributes.filter((attribute) => attribute.key.startsWith('kubb.plugin') && attribute.key !== 'kubb.plugin_options')

    expect(filters).toStrictEqual([
      { key: 'kubb.plugins', value: { arrayValue: { values: [{ stringValue: 'plugin-ts' }, { stringValue: 'plugin-zod' }] } } },
      { key: 'kubb.plugin.plugin-ts', value: { boolValue: true } },
      { key: 'kubb.plugin.plugin-zod', value: { boolValue: true } },
    ])
  })

  it('sends the shape of the plugin options with enum-like values, without usedEnumNames', () => {
    const plugins = [{ name: 'plugin-ts', options: { output: { path: 'types' }, enumType: 'asConst', usedEnumNames: ['Pet'] } }]
    const span = getSpan({ plugins })

    expect(span.attributes.find((attribute) => attribute.key === 'kubb.plugin_options')?.value).toStrictEqual({
      arrayValue: {
        values: [
          {
            kvlistValue: {
              values: [
                { key: 'name', value: { stringValue: 'plugin-ts' } },
                { key: 'options', value: { stringValue: '{"output":{"path":"types"},"enumType":"asConst"}' } },
              ],
            },
          },
        ],
      },
    })
    expect(plugins[0]!.options.usedEnumNames).toStrictEqual(['Pet'])
  })

  it('keeps booleans, numbers and enum-like strings, and replaces secrets, paths, URLs, functions, BigInt and cycles with their type', () => {
    const cyclic: Record<string, unknown> = { name: 'loop' }
    cyclic.self = cyclic

    expect(
      toOptionShape({
        baseURL: 'https://api.internal.example',
        headers: { Authorization: 'Bearer token' },
        apiKey: 'abc123',
        banner: '/* generated */',
        output: { path: './src/gen', clean: true },
        paramsCasing: 'camelcase',
        retries: 3,
        include: [{ type: 'tag', pattern: 'pets' }],
        transform: () => 'x',
        big: 1n,
        cyclic,
      }),
    ).toStrictEqual({
      baseURL: 'string',
      headers: { Authorization: 'string' },
      apiKey: 'string',
      banner: 'string',
      output: { path: 'string', clean: true },
      paramsCasing: 'camelcase',
      retries: 3,
      include: 'array',
      transform: 'function',
      big: 'bigint',
      cyclic: { name: 'loop', self: { name: 'loop', self: { name: 'loop', self: 'object' } } },
    })
  })

  it('sends each problem diagnostic as a grouped span event without its message', () => {
    const span = getSpan({
      status: 'failed',
      diagnostics: [
        { code: Diagnostics.code.refNotFound, severity: 'warning', message: '/home/me/spec.yaml#/Pet', plugin: 'plugin-ts' },
        { code: Diagnostics.code.refNotFound, severity: 'warning', message: '/home/me/spec.yaml#/Order', plugin: 'plugin-ts' },
        { code: Diagnostics.code.internalError, severity: 'error', message: 'boom' },
        Diagnostics.performance({ plugin: 'plugin-ts', duration: 10 }),
      ],
    })

    expect(span.events.map((event) => event.attributes)).toStrictEqual([
      [
        { key: 'kubb.diagnostic.code', value: { stringValue: 'KUBB_REF_NOT_FOUND' } },
        { key: 'kubb.diagnostic.severity', value: { stringValue: 'warning' } },
        { key: 'kubb.diagnostic.plugin', value: { stringValue: 'plugin-ts' } },
        { key: 'kubb.diagnostic.count', value: { intValue: 2 } },
      ],
      [
        { key: 'kubb.diagnostic.code', value: { stringValue: 'KUBB_INTERNAL_ERROR' } },
        { key: 'kubb.diagnostic.severity', value: { stringValue: 'error' } },
        { key: 'kubb.diagnostic.count', value: { intValue: 1 } },
      ],
    ])
    expect(JSON.stringify(span)).not.toContain('/home/me')
  })

  it('sends where a problem points and what its cause was, without names, paths, or messages', () => {
    const cause = Object.assign(new TypeError("Cannot read properties of undefined (reading 'petName')"), { code: 'ERR_INVALID_ARG_TYPE' })
    cause.stack = [
      "TypeError: Cannot read properties of undefined (reading 'petName')",
      '    at resolveRef (/home/me/app/node_modules/.pnpm/@kubb+adapter-oas@5.0.0/node_modules/@kubb/adapter-oas/dist/index.js:120:11)',
      '    at myGenerator (/home/me/app/kubb.config.ts:4:2)',
    ].join('\n')
    const span = getSpan({
      status: 'failed',
      diagnostics: [
        {
          code: Diagnostics.code.pluginFailed,
          severity: 'error',
          message: 'plugin-ts crashed in /home/me/app',
          plugin: 'plugin-ts',
          location: { kind: 'schema', pointer: '#/components/schemas/Pet/properties/petName' },
          cause: new Error('wrapper', { cause }),
        },
      ],
    })

    expect(span.events.map((event) => event.attributes)).toStrictEqual([
      [
        { key: 'kubb.diagnostic.code', value: { stringValue: 'KUBB_PLUGIN_FAILED' } },
        { key: 'kubb.diagnostic.severity', value: { stringValue: 'error' } },
        { key: 'kubb.diagnostic.plugin', value: { stringValue: 'plugin-ts' } },
        { key: 'kubb.diagnostic.location', value: { stringValue: 'schema' } },
        { key: 'kubb.diagnostic.pointer', value: { stringValue: '#/components/schemas/*/properties/*' } },
        { key: 'kubb.diagnostic.error_type', value: { stringValue: 'TypeError' } },
        { key: 'kubb.diagnostic.error_code', value: { stringValue: 'ERR_INVALID_ARG_TYPE' } },
        { key: 'kubb.diagnostic.count', value: { intValue: 1 } },
      ],
    ])
    expect(JSON.stringify(span)).not.toMatch(/home|petName|Pet\b/)
  })

  it('leaves out a custom error class, a code that is not a code, and a pointer that is not a string', () => {
    const cause = Object.assign(new Error('boom'), { code: '/home/me/spec.yaml', name: 'AcmeBillingError' })
    const span = getSpan({
      status: 'failed',
      diagnostics: [
        { code: Diagnostics.code.pluginFailed, severity: 'error', message: 'boom', location: { kind: 'schema', pointer: undefined as never }, cause },
        { code: 'my.custom key' as never, severity: 'error', message: 'boom' },
      ],
    })

    expect(span.events[0]!.attributes.map((attribute) => attribute.key)).toStrictEqual([
      'kubb.diagnostic.code',
      'kubb.diagnostic.severity',
      'kubb.diagnostic.location',
      'kubb.diagnostic.count',
    ])
    expect(span.attributes.find((attribute) => attribute.key === 'kubb.error_codes')?.value).toStrictEqual({ stringValue: 'KUBB_PLUGIN_FAILED' })
  })

  it.each([
    ['ENOENT', 'ENOENT'],
    ['EAI_AGAIN', 'EAI_AGAIN'],
    ['ERR_MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'],
    ['UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_CONNECT_TIMEOUT'],
    ['ACME_BILLING_FAILED', undefined],
    ['E_ACME', undefined],
  ])('sends the error code %s only when it is a Node.js code', (code, expected) => {
    const span = getSpan({
      status: 'failed',
      diagnostics: [{ code: Diagnostics.code.pluginFailed, severity: 'error', message: 'boom', cause: Object.assign(new Error('boom'), { code }) }],
    })

    expect(span.events[0]!.attributes.find((attribute) => attribute.key === 'kubb.diagnostic.error_code')?.value).toStrictEqual(
      expected && { stringValue: expected },
    )
  })

  it('lists the codes that failed the run as span attributes, warnings left out', () => {
    const { attributes } = getSpan({
      status: 'failed',
      diagnostics: [
        { code: Diagnostics.code.refNotFound, severity: 'error', message: 'a' },
        { code: Diagnostics.code.refNotFound, severity: 'error', message: 'b' },
        { code: Diagnostics.code.inputNotFound, severity: 'error', message: 'c' },
        { code: Diagnostics.code.deprecated, severity: 'warning', message: 'd' },
      ],
    })

    expect(attributes.filter((attribute) => attribute.key.startsWith('kubb.error'))).toStrictEqual([
      { key: 'kubb.error_codes', value: { stringValue: 'KUBB_INPUT_NOT_FOUND,KUBB_REF_NOT_FOUND' } },
    ])
  })

  it('builds a valid OTLP trace payload with status code 2 for a failed run', () => {
    const [resourceSpan] = payload({ plugins: [{ name: 'plugin-ts', options: { output: { path: 'types' } } }], status: 'failed' }).resourceSpans
    expect(resourceSpan!.resource.attributes).toContainEqual({
      key: 'service.name',
      value: { stringValue: 'kubb' },
    })
    const [span] = resourceSpan!.scopeSpans[0]!.spans

    expect(resourceSpan!.scopeSpans[0]!.scope.name).toBe('kubb-cli')
    expect(span!.name).toBe('generate')
    expect(span!.status?.code).toBe(2)
    expect(span!.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(span!.spanId).toMatch(/^[0-9a-f]{16}$/)
    expect(typeof span!.startTimeUnixNano).toBe('string')
    expect(typeof span!.endTimeUnixNano).toBe('string')
    expect(span!.attributes.find((attribute) => attribute.key === 'kubb.status')?.value).toStrictEqual({ stringValue: 'failed' })
  })
})

describe('sendTelemetry', () => {
  it('starts no process when DO_NOT_TRACK=1', async () => {
    vi.stubEnv('DO_NOT_TRACK', '1')

    await sendTelemetry(payload({ plugins: [{ name: 'plugin-ts', options: {} }] }))

    expect(spawn).not.toHaveBeenCalled()
  })

  it('pipes the payload to a detached sender process and lets the CLI exit without it', async () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    const child = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { end: vi.fn() }), unref: vi.fn() })
    vi.mocked(spawn).mockReturnValue(child as never)

    await sendTelemetry(payload())

    expect(spawn).toHaveBeenCalledWith(process.execPath, ['-e', SENDER_SCRIPT], expect.objectContaining({ detached: true }))
    expect(JSON.parse(child.stdin.end.mock.calls[0]![0])).toHaveProperty('resourceSpans')
    expect(child.unref).toHaveBeenCalledOnce()
  })

  it('resolves without throwing when the process cannot start', async () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    vi.mocked(spawn).mockImplementation(() => {
      throw new Error('spawn EAGAIN')
    })

    await expect(sendTelemetry(payload({ duration: 500, filesCreated: 0, status: 'failed' }))).resolves.toBeUndefined()
  })
})

describe('SENDER_SCRIPT', () => {
  it('posts the stdin body to the OTLP endpoint and swallows a network error', async () => {
    const stdin = Object.assign(new EventEmitter(), { setEncoding: () => stdin })
    const fetch = vi.fn().mockRejectedValue(new Error('Network error'))

    runInNewContext(SENDER_SCRIPT, { process: { stdin }, fetch, AbortSignal })
    stdin.emit('data', '{"resourceSpans":')
    stdin.emit('data', '[]}')
    stdin.emit('end')

    expect(fetch).toHaveBeenCalledWith(
      'https://otlp.kubb.dev/v1/traces',
      expect.objectContaining({ method: 'POST', body: '{"resourceSpans":[]}', headers: expect.objectContaining({ 'Kubb-Telemetry-Source': 'kubb-cli' }) }),
    )
  })
})

describe('toPointerShape', () => {
  it.each([
    ['#/components/schemas/Pet', '#/components/schemas/*'],
    ['#/paths/~1pets~1{id}/get/responses/200/content/application~1json/schema', '#/paths/*/get/responses/200/content/*/schema'],
    ['#/definitions/Pet/allOf/0', '#/definitions/*/allOf/0'],
    ['#/components/schemas/20240131', '#/components/schemas/*'],
    ['/components/schemas/Pet', '/components/schemas/*'],
    ['./shared/pets.yaml#/Pet', '<file>#/*'],
    ['https://example.com/spec.json#/components/schemas/Pet', '<file>#/components/schemas/*'],
    ['pets.yaml', '*'],
    ['', ''],
  ])('reduces %s to %s', (pointer, expected) => {
    expect(toPointerShape(pointer)).toBe(expected)
  })
})

describe('trackRun', () => {
  it('never throws into the run when the payload cannot be built', async () => {
    vi.stubEnv('DO_NOT_TRACK', '')
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '')
    const diagnostic = Object.defineProperty({ code: Diagnostics.code.unknown, message: 'boom' }, 'severity', {
      get() {
        throw new Error('not readable')
      },
    })
    const diagnostics = [diagnostic as never]

    await expect(trackRun({ command: 'generate', hrStart: process.hrtime() })({ status: 'failed', diagnostics })).resolves.toBeUndefined()
    expect(spawn).not.toHaveBeenCalled()
  })

  it('builds no payload when telemetry is disabled', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')

    await trackRun({ command: 'generate', hrStart: process.hrtime() })({ status: 'success' })

    expect(spawn).not.toHaveBeenCalled()
  })
})

describe('toRemoteSlug', () => {
  it.each([
    ['git@github.com:Acme/Api.git', 'github.com/acme/api'],
    ['https://github.com/acme/api.git', 'github.com/acme/api'],
    ['https://jane:ghp_secret@github.com/acme/api', 'github.com/acme/api'],
    ['ssh://git@gitlab.acme.dev:2222/team/sub/api.git', 'gitlab.acme.dev/team/sub/api'],
    ['https://github.com/acme/api/', 'github.com/acme/api'],
    ['https://github.com/acme/api.git/', 'github.com/acme/api'],
    ['"https://jane:ghp_secret@github.com/acme/api.git"', 'github.com/acme/api'],
    ['git@gitlab.acme.dev:123/api.git', 'gitlab.acme.dev/123/api'],
  ])('reads %s as %s', (url, expected) => {
    expect(toRemoteSlug(`[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n`)).toBe(expected)
  })

  it.each([
    ['no remote', '[core]\n\tbare = false\n'],
    ['another remote only', '[remote "upstream"]\n\turl = git@github.com:acme/api.git\n'],
    ['a local path', '[remote "origin"]\n\turl = backup\n'],
    ['an absolute path', '[remote "origin"]\n\turl = /srv/git/api.git\n'],
    ['a relative path', '[remote "origin"]\n\turl = ../api.git\n'],
    ['a file URL', '[remote "origin"]\n\turl = file:///srv/git/api.git\n'],
    ['a Windows path', '[remote "origin"]\n\turl = C:\\git\\api.git\n'],
  ])('returns undefined for %s', (_name, config) => {
    expect(toRemoteSlug(config)).toBeUndefined()
  })
})

describe('getProjectId', () => {
  it('hashes the origin remote of the nearest repository, the same from a subfolder and over HTTPS or SSH', async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const root = await mkdtemp(join(tmpdir(), 'kubb-project-'))
    try {
      await mkdir(join(root, '.git'))
      await mkdir(join(root, 'packages', 'api'), { recursive: true })
      await writeFile(join(root, '.git', 'config'), '[remote "origin"]\n\turl = https://jane:ghp_secret@github.com/acme/api.git\n')
      const id = getProjectId(join(root, 'packages', 'api'))

      expect(id).toMatch(/^[0-9a-f]{16}$/)
      expect(id).toBe(getProjectId(root))

      await writeFile(join(root, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:acme/api.git\n')
      expect(getProjectId(root)).toBe(id)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('reads uppercase section and key names', () => {
    expect(toRemoteSlug('[REMOTE "origin"]\n\tURL = git@github.com:acme/api.git\n')).toBe('github.com/acme/api')
  })

  it('follows a .git file to the shared config of a worktree, and never falls through to a parent repository', async () => {
    const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const root = await mkdtemp(join(tmpdir(), 'kubb-project-'))
    try {
      await mkdir(join(root, '.git', 'worktrees', 'feature'), { recursive: true })
      await writeFile(join(root, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:acme/api.git\n')
      await writeFile(join(root, '.git', 'worktrees', 'feature', 'commondir'), '../..\n')
      await mkdir(join(root, 'worktree'))
      await writeFile(join(root, 'worktree', '.git'), `gitdir: ${join(root, '.git', 'worktrees', 'feature')}\n`)
      await mkdir(join(root, 'nested', '.git'), { recursive: true })
      await writeFile(join(root, 'nested', '.git', 'config'), '[core]\n\tbare = false\n')

      expect(getProjectId(join(root, 'worktree'))).toBe(getProjectId(root))
      expect(getProjectId(root)).toMatch(/^[0-9a-f]{16}$/)
      expect(getProjectId(join(root, 'nested'))).toBeUndefined()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('returns undefined outside a git repository', async () => {
    const { tmpdir } = await import('node:os')

    expect(getProjectId(tmpdir())).toBeUndefined()
  })
})
