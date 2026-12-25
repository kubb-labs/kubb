import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { type Diagnostic, Diagnostics, type ProblemDiagnostic } from '@kubb/core'
import { getElapsedMs, getErrorChain, isCIEnvironment, runtime } from '@internals/utils'
import { getAgentProfile } from 'gunshi/agent'
import { version } from '../package.json'
import { cliHarness, TELEMETRY_URL } from './utils/harness.ts'
import { readTelemetrySettings } from './utils/telemetrySettings.ts'

/** OpenTelemetry ingestion endpoint for anonymous usage telemetry. */
const OTLP_ENDPOINT = TELEMETRY_URL

export type TelemetryCommand = 'generate' | 'studio' | 'validate'

/**
 * Anonymous plugin name and options snapshot sent with each telemetry event.
 */
export type TelemetryPlugin = {
  /**
   * Plugin name as registered in the Kubb config, e.g. `'@kubb/plugin-ts'`.
   */
  name: string
  /**
   * The plugin options as the user passed them. Only their shape is sent, see {@link toOptionShape}.
   */
  options: Record<string, unknown>
}

/** One command a run started after generating: a formatter, a linter, or a `postGenerate` command. */
export type TelemetryStep = {
  name: 'format' | 'lint' | 'post_generate'
  /** The executable as the run started it. Only a known tool name is sent, see {@link KNOWN_TOOLS}. */
  tool?: string
  /** How long the command ran, in milliseconds. */
  duration: number
  success: boolean
  exitCode?: number
}

/** How a command run ended, as the command reports it to the function {@link trackRun} returned. */
export type RunResult = {
  status: 'success' | 'failed'
  plugins?: Array<TelemetryPlugin>
  filesCreated?: number
  /** How many operations and schemas the parsed input holds, summed over the configs. */
  nodeCounts?: { operations: number; schemas: number }
  /** The format, lint, and post-generate commands the run started. */
  steps?: Array<TelemetryStep>
  /**
   * Diagnostics the run collected. Each problem is sent as its code, severity, plugin, pointer shape, and the
   * wrapped error's class and code, never its message.
   */
  diagnostics?: Array<Diagnostic>
}

export type OtlpValue =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: number }
  | { arrayValue: { values: Array<OtlpValue> } }
  | { kvlistValue: { values: Array<OtlpAttribute> } }

export type OtlpAttribute = { key: string; value: OtlpValue }

export type OtlpSpan = {
  traceId: string
  spanId: string
  name: string
  kind: number
  startTimeUnixNano: string
  endTimeUnixNano: string
  attributes: Array<OtlpAttribute>
  events: Array<{ name: string; timeUnixNano: string; attributes: Array<OtlpAttribute> }>
  status: { code: number }
}

export type OtlpPayload = {
  resourceSpans: Array<{
    resource: { attributes: Array<OtlpAttribute> }
    scopeSpans: Array<{ scope: { name: string; version: string }; spans: Array<OtlpSpan> }>
  }>
}

export type OtlpPayloadOptions = RunResult & { command: TelemetryCommand; duration: number }

/**
 * Returns `true` when the security rules of this run refuse the telemetry host, which `DO_NOT_TRACK` and `KUBB_DISABLE_TELEMETRY` make them do.
 */
export function isDisabledByEnv(): boolean {
  return !cliHarness().allows(OTLP_ENDPOINT)
}

/**
 * Returns `true` when telemetry is off: by `DO_NOT_TRACK` or `KUBB_DISABLE_TELEMETRY`, or by `kubb telemetry disable` on this machine.
 */
export function isDisabled(): boolean {
  return isDisabledByEnv() || readTelemetrySettings().enabled === false
}

/** Returns `true` when `KUBB_TELEMETRY_DEBUG` asks to print the payload instead of sending it. */
export function isDebug(): boolean {
  return ['1', 'true'].includes(process.env.KUBB_TELEMETRY_DEBUG ?? '')
}

/** Tracks one command run for the running CLI version; returns the reporter the command calls once it knows how it ended. */
export function trackRun({ command, hrStart }: { command: TelemetryCommand; hrStart: [number, number] }): (result: RunResult) => Promise<void> {
  return async (result) => {
    if (isDisabled()) return
    try {
      await sendTelemetry(buildOtlpPayload({ command, duration: Math.round(getElapsedMs(hrStart)), ...result }))
    } catch (_e) {
      // Fail silently, telemetry must never break the run
    }
  }
}

// An enum-like option value: one word of letters and digits, such as `asConst`, `camelcase` or `zod`.
const ENUM_VALUE = /^[A-Za-z][A-Za-z0-9]{0,31}$/
const SECRET_KEY = /token|secret|password|passwd|auth|credential|api_?key/i

/**
 * The shape of a plugin's options. Booleans, numbers and enum-like strings such as `'asConst'` keep
 * their value. Every other value becomes its type name, so a path, a URL, a banner, or a value under
 * a key such as `token` never leaves the machine. A cycle or `BigInt` cannot make `JSON.stringify` throw.
 *
 * @example
 * toOptionShape({ output: { path: './gen', clean: true }, enumType: 'asConst' })
 * // { output: { path: 'string', clean: true }, enumType: 'asConst' }
 */
export function toOptionShape(value: unknown, depth = 0, key = ''): unknown {
  if (value === undefined || value === null || typeof value === 'boolean' || typeof value === 'number') return value
  if (typeof value === 'string') return ENUM_VALUE.test(value) && !SECRET_KEY.test(key) ? value : 'string'
  if (Array.isArray(value)) return 'array'
  // The depth cap ends a cyclic or deeply nested object without tracking what was visited.
  if (typeof value !== 'object' || depth >= 4) return typeof value
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, toOptionShape(item, depth + 1, name)]))
}

// A diagnostic code such as `KUBB_REF_NOT_FOUND`.
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/
// A Node.js error code: a system code such as `ENOENT` or `EAI_AGAIN`, or an `ERR_` code. A code a plugin made up can name its owner.
const NODE_ERROR_CODE = /^(?:E[A-Z0-9]{2,15}|EAI_[A-Z]{2,15}|(?:UND_)?ERR_[A-Z0-9_]{1,56})$/
// A class a user or a private plugin defines can name their company, so only these are sent.
const ERROR_TYPES = new Set(
  'Error TypeError RangeError ReferenceError SyntaxError EvalError URIError AggregateError AbortError TimeoutError DiagnosticError'.split(' '),
)
// OpenAPI and JSON Schema keywords. Any other pointer segment is a name the user chose.
const POINTER_KEYWORDS = new Set(
  [
    'components definitions $defs schemas responses parameters requestBodies headers examples securitySchemes links callbacks pathItems',
    'paths webhooks servers variables get put post delete patch options head trace requestBody content schema',
    'properties patternProperties additionalProperties items prefixItems allOf anyOf oneOf not discriminator mapping enum default',
  ].flatMap((words) => words.split(' ')),
)

/**
 * The shape of a JSON pointer or `$ref`: names become `*`, and a file or URL becomes `<file>`.
 *
 * @example
 * toPointerShape('#/components/schemas/Pet') // '#/components/schemas/*'
 * toPointerShape('./pets.yaml#/Pet') // '<file>#/*'
 */
export function toPointerShape(pointer: unknown): string | undefined {
  if (typeof pointer !== 'string') return undefined
  const hash = pointer.indexOf('#')
  const segments = pointer
    .slice(hash + 1)
    .split('/')
    .map((segment) => (segment === '' || POINTER_KEYWORDS.has(segment) || /^\d{1,4}$/.test(segment) ? segment : '*'))
  return `${hash > 0 ? '<file>' : ''}${hash === -1 ? '' : '#'}${segments.join('/')}`
}

/** `value` when it is a string that passes `test`. Anything else could hold a name or a path. */
function allow(value: unknown, test: (value: string) => boolean): string | undefined {
  return typeof value === 'string' && test(value) ? value : undefined
}

/**
 * The span event attributes for one problem. Messages, names, and paths are left out.
 */
function toDiagnosticAttributes({ code, severity, plugin, location, cause }: ProblemDiagnostic): Array<OtlpAttribute> {
  // The innermost error is the one that was thrown first.
  const root: (Error & { code?: unknown }) | undefined = getErrorChain(cause).at(-1)
  const details = {
    code,
    severity,
    plugin,
    'location.kind': location?.kind,
    'location.pointer': location && 'pointer' in location ? toPointerShape(location.pointer) : undefined,
    cause_code: allow(root?.code, (code) => NODE_ERROR_CODE.test(code)),
  }
  const errorType = allow(root?.name, (name) => ERROR_TYPES.has(name))
  return [
    ...Object.entries(details).flatMap(([name, value]) => (value ? [{ key: `kubb.diagnostic.${name}`, value: { stringValue: value } }] : [])),
    ...(errorType ? [{ key: 'error.type', value: { stringValue: errorType } }] : []),
  ]
}

/**
 * The `origin` remote of a git config as `host/path`, lowercase, without credentials, protocol, port, or `.git`.
 * The same repository gets the same result over HTTPS and SSH. A local path or `file://` remote gives `undefined`,
 * since it differs per machine.
 *
 * @example
 * toRemoteSlug('[remote "origin"]\n\turl = git@github.com:Acme/Api.git') // 'github.com/acme/api'
 */
export function toRemoteSlug(gitConfig: string): string | undefined {
  let inOrigin = false
  let url: string | undefined
  for (const line of gitConfig.split(/\r?\n/)) {
    const section = line.match(/^\s*\[\s*([^\]]*?)\s*\]/)?.[1]
    if (section !== undefined) {
      inOrigin = /^remote\s+"origin"$/i.test(section)
      continue
    }
    if (inOrigin) url = line.match(/^\s*url\s*=\s*"?([^"\s]+)"?\s*$/i)?.[1] ?? url
  }
  if (!url || /^(?:[/.~\\]|file:|[a-z]:[\\/])/i.test(url)) return undefined

  // `ssh://git@host:2222/owner/name` has a port after the host. `git@host:owner/name` has the path there.
  const hostAndPath = /^[a-z][a-z0-9+.-]*:\/\//i.test(url)
    ? url.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?([^/:]+)(?::\d+)?/i, '$1')
    : url
        .match(/^(?:[^/@:]*@)?([^/:]+):(.+)$/)
        ?.slice(1)
        .join('/')
  const slug = hostAndPath
    ?.replace(/\/+$/, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\.git$/i, '')
    .toLowerCase()
  return slug?.includes('/') ? slug : undefined
}

/**
 * The folder that holds the git `config` for the repository at `dir`, or `undefined` when `dir` has no `.git`.
 * A worktree or submodule keeps `.git` as a file that points to the real folder.
 */
function findGitDir(dir: string): string | undefined {
  const dotGit = path.join(dir, '.git')
  const stat = statSync(dotGit, { throwIfNoEntry: false })
  if (!stat || stat.isDirectory()) return stat && dotGit

  const pointer = readFileSync(dotGit, 'utf8').match(/^gitdir:\s*(.+)$/m)?.[1]
  if (!pointer) return undefined
  const gitDir = path.resolve(dir, pointer.trim())
  try {
    // A linked worktree shares the config of the main repository.
    return path.resolve(gitDir, readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim())
  } catch (_e) {
    return gitDir
  }
}

/**
 * An anonymous id for the project in `cwd`: the first 16 hex characters of the SHA-256 of its git `origin` remote.
 * It is the same on every machine and in CI, so runs of one project can be counted together.
 * `undefined` outside a git repository or without an `origin` remote. The nearest repository decides, so a
 * repository without a remote never gets the id of a parent repository.
 */
export function getProjectId(cwd: string = process.cwd()): string | undefined {
  try {
    for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
      const gitDir = findGitDir(dir)
      if (gitDir) {
        const slug = toRemoteSlug(readFileSync(path.join(gitDir, 'config'), 'utf8'))
        return slug && createHash('sha256').update(slug).digest('hex').slice(0, 16)
      }
      if (dir === path.dirname(dir)) return undefined
    }
  } catch (_e) {
    return undefined
  }
}

// CI providers by the environment variable each one sets. The order decides when two are set.
const CI_PROVIDERS = {
  GITHUB_ACTIONS: 'GitHub Actions',
  GITLAB_CI: 'GitLab CI',
  BITBUCKET_BUILD_NUMBER: 'Bitbucket Pipelines',
  JENKINS_URL: 'Jenkins',
  CIRCLECI: 'CircleCI',
  TRAVIS: 'Travis CI',
  TEAMCITY_VERSION: 'TeamCity',
  BUILDKITE: 'Buildkite',
  TF_BUILD: 'Azure Pipelines',
  VERCEL: 'Vercel',
  NETLIFY: 'Netlify',
} as const
// `process.arch` to the OpenTelemetry `host.arch` values.
const HOST_ARCH: Record<string, string> = { x64: 'amd64', arm64: 'arm64', arm: 'arm32', ia32: 'x86', ppc64: 'ppc64', s390x: 's390x' }
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'deno'])
// A `postGenerate` command can be any program, such as a private script, so only these names are sent.
// `AI_AGENT` can hold any text, such as an internal agent name, so only these names are sent.
const KNOWN_AGENTS = new Set('claude claude-code codex cursor gemini opencode replit pi auggie goose devin kiro'.split(' '))
const KNOWN_TOOLS = new Set('prettier biome oxfmt eslint oxlint dprint tsc tsgo npm npx pnpm yarn bun bunx deno node'.split(' '))

/**
 * The package manager that started the run and its major version, read from `npm_config_user_agent`.
 * Empty when the CLI did not run through a package manager.
 *
 * @example
 * // npm_config_user_agent = 'pnpm/10.4.1 npm/? node/v22.14.0 linux x64'
 * getPackageManager() // { name: 'pnpm', version: '10' }
 */
export function getPackageManager(userAgent: string | undefined = process.env.npm_config_user_agent): { name?: string; version?: string } {
  const [, name, version] = userAgent?.match(/^([a-z]+)\/(\d+)/) ?? []
  return name && PACKAGE_MANAGERS.has(name) ? { name, version } : {}
}

/**
 * The attributes that describe where the CLI runs: runtime, operating system, CI, Docker, package manager, AI agent,
 * and the project ID. Every value is from a fixed list, a version number, or the hash from {@link getProjectId}.
 */
function getEnvironmentAttributes(): Array<OtlpAttribute> {
  const agent = getAgentProfile()
  const platform = os.platform()
  const ci = isCIEnvironment()
  const ciName = ci ? Object.entries(CI_PROVIDERS).find(([name]) => process.env[name])?.[1] : undefined
  const packageManager = getPackageManager()
  const strings = {
    'process.runtime.name': runtime.name,
    'process.runtime.version': runtime.version.split('.')[0],
    'os.type': platform === 'win32' ? 'windows' : platform,
    'host.arch': HOST_ARCH[process.arch],
    'kubb.ci_name': ciName,
    'kubb.package_manager': packageManager.name,
    'kubb.package_manager_version': packageManager.version,
    // An agent can put its version in the name, such as `claude-code_2-1-358_agent`.
    'kubb.agent': agent.isAgent ? allow(agent.name?.split('_')[0], (name) => KNOWN_AGENTS.has(name)) : undefined,
    'kubb.project_id': getProjectId(),
  }
  return [
    ...Object.entries(strings).flatMap(([key, value]) => (value ? [{ key, value: { stringValue: value } }] : [])),
    { key: 'kubb.ci', value: { boolValue: ci } },
    { key: 'kubb.docker', value: { boolValue: existsSync('/.dockerenv') } },
    // A terminal on stdin means a person typed the command; agents, scripts, and CI pipe it.
    { key: 'process.interactive', value: { boolValue: process.stdin.isTTY === true } },
  ]
}

/**
 * The OTLP trace payload for one run: a span named after the command whose attributes are the
 * anonymous run facts. The attribute keys are the contract with otlp.kubb.dev.
 *
 * @see https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/
 */
export function buildOtlpPayload({
  command,
  duration,
  status,
  plugins = [],
  filesCreated = 0,
  nodeCounts,
  steps = [],
  diagnostics = [],
}: OtlpPayloadOptions): OtlpPayload {
  const traceId = randomBytes(16).toString('hex')
  const spanId = randomBytes(8).toString('hex')
  const endTimeNs = BigInt(Date.now()) * 1_000_000n
  const startTimeNs = endTimeNs - BigInt(duration) * 1_000_000n
  const pluginNames = [...new Set(plugins.map((plugin) => plugin.name))].sort()

  const attributes: Array<OtlpAttribute> = [
    { key: 'kubb.command', value: { stringValue: command } },
    { key: 'kubb.status', value: { stringValue: status === 'success' ? 'success' : 'failure' } },
    ...getEnvironmentAttributes(),
    { key: 'kubb.file_count', value: { intValue: filesCreated } },
    // The operation and schema counts are zero when no build started, such as after a config that did not load.
    ...(nodeCounts && nodeCounts.operations + nodeCounts.schemas > 0
      ? [
          { key: 'kubb.operation_count', value: { intValue: nodeCounts.operations } },
          { key: 'kubb.schema_count', value: { intValue: nodeCounts.schemas } },
        ]
      : []),
    // One string, since the telemetry backend filters on text and not on list items.
    ...(pluginNames.length ? [{ key: 'kubb.plugins', value: { stringValue: pluginNames.join(',') } }] : []),
    {
      key: 'kubb.plugin_options',
      value: {
        arrayValue: {
          values: plugins.map((p) => ({
            kvlistValue: {
              values: [
                { key: 'name', value: { stringValue: p.name } },
                {
                  key: 'options',
                  value: {
                    stringValue: JSON.stringify(toOptionShape({ ...p.options, usedEnumNames: undefined })),
                  },
                },
              ],
            },
          })),
        },
      },
    },
  ]

  // Messages can hold file paths or schema names, so `toDiagnosticAttributes` picks what is sent. Grouping by
  // code, severity, and plugin keeps the payload small when a large spec repeats the same warning.
  const problems = diagnostics.filter(Diagnostics.isProblem)
  const groups = new Map<string, { details: Array<OtlpAttribute>; count: number }>()
  for (const problem of problems) {
    const key = `${problem.code}\0${problem.severity}\0${problem.plugin ?? ''}`
    const group = groups.get(key) ?? { details: toDiagnosticAttributes(problem), count: 0 }
    group.count++
    groups.set(key, group)
  }
  const events = [
    ...[...groups.values()].map(({ details, count }) => ({
      name: 'kubb.diagnostic',
      timeUnixNano: String(endTimeNs),
      attributes: [...details, { key: 'kubb.diagnostic.count', value: { intValue: count } }],
    })),
    ...steps.map((step) => ({
      name: 'kubb.step',
      timeUnixNano: String(endTimeNs),
      attributes: [
        { key: 'kubb.step.name', value: { stringValue: step.name } },
        ...(step.tool && KNOWN_TOOLS.has(step.tool) ? [{ key: 'kubb.step.tool', value: { stringValue: step.tool } }] : []),
        { key: 'kubb.step.status', value: { stringValue: step.success ? 'success' : 'failure' } },
        { key: 'kubb.step.duration_ms', value: { intValue: Math.round(step.duration) } },
        ...(step.exitCode === undefined ? [] : [{ key: 'kubb.step.exit_code', value: { intValue: step.exitCode } }]),
      ],
    })),
  ]
  // The telemetry backend filters on span attributes, not on span events, so the error codes are repeated here.
  // A plugin written in JavaScript can report any string as a code, so only code-shaped ones are listed.
  const errorCodes = [...new Set(problems.filter(({ severity, code }) => severity === 'error' && ERROR_CODE.test(code)).map(({ code }) => code))].sort()
  if (errorCodes.length) attributes.push({ key: 'kubb.error_codes', value: { stringValue: errorCodes.join(',') } })

  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'kubb' } },
            { key: 'service.version', value: { stringValue: version } },
            { key: 'telemetry.sdk.language', value: { stringValue: 'nodejs' } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'kubb-cli', version },
            spans: [
              {
                traceId,
                spanId,
                name: command,
                kind: 1,
                startTimeUnixNano: String(startTimeNs),
                endTimeUnixNano: String(endTimeNs),
                attributes,
                events,
                status: {
                  code: status === 'success' ? 1 : 2,
                },
              },
            ],
          },
        ],
      },
    ],
  }
}

/**
 * Source for the detached process that posts one payload, read from stdin, to the OTLP endpoint.
 * It runs with `node -e` or `bun -e`, so it holds no imports.
 */
export const SENDER_SCRIPT = `let body = ''
process.stdin.setEncoding('utf8').on('data', (chunk) => (body += chunk)).on('end', () => {
  fetch(${JSON.stringify(`${OTLP_ENDPOINT}/v1/traces`)}, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Kubb-Telemetry-Version': '1', 'Kubb-Telemetry-Source': 'kubb-cli' },
    body,
    signal: AbortSignal.timeout(5000),
  }).catch(() => {})
})`

/**
 * Send an OTLP payload to the Kubb endpoint. Sends nothing when {@link isDisabled}, and with
 * `KUBB_TELEMETRY_DEBUG` prints the payload to stderr instead. Fails silently so telemetry never
 * interrupts a run. No file paths, OpenAPI specs, or secrets are sent.
 *
 * A detached process sends the request, so the CLI exits without waiting on the network.
 */
export async function sendTelemetry(payload: OtlpPayload): Promise<void> {
  if (isDisabled()) return
  if (isDebug()) {
    // stderr, so the payload never lands in a stream a script parses.
    console.error(`[telemetry] not sent, debug mode\n${JSON.stringify(payload, null, 2)}`)
    return
  }

  try {
    const child = spawn(process.execPath, ['-e', SENDER_SCRIPT], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    child.on('error', () => {})
    child.stdin?.on('error', () => {})
    child.stdin?.end(JSON.stringify(payload))
    child.unref()
  } catch (_e) {
    // Fail silently, telemetry must never break the run
  }
}
