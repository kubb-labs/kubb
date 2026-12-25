import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import os from 'node:os'
import process from 'node:process'
import { type Diagnostic, Diagnostics, type ProblemDiagnostic } from '@kubb/core'
import { getElapsedMs, getErrorChain, isCIEnvironment, runtime } from '@internals/utils'
import { getAgentProfile } from 'gunshi/agent'
import { version } from '../package.json'
import { cliHarness, TELEMETRY_URL } from './utils/harness.ts'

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

/** How a command run ended, as the command reports it to the function {@link trackRun} returned. */
export type RunResult = {
  status: 'success' | 'failed'
  plugins?: Array<TelemetryPlugin>
  filesCreated?: number
  /**
   * Diagnostics the run collected. Each problem is sent as its code, severity, plugin, pointer shape, and the
   * wrapped error's class, code, and Kubb stack frames, never its message.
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
export function isDisabled(): boolean {
  return !cliHarness().allows(OTLP_ENDPOINT)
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

// An error code such as `ENOENT` or `ERR_MODULE_NOT_FOUND`.
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/
const KUBB_FRAME_FILE = /^(?:@kubb\/[\w.-]+|kubb)\/[\w./-]+:\d+:\d+$/
const MAX_STACK_FRAMES = 8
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
export function toPointerShape(pointer: string): string {
  const hash = pointer.indexOf('#')
  const segments = pointer
    .slice(hash + 1)
    .split('/')
    .map((segment) => (segment === '' || POINTER_KEYWORDS.has(segment) || /^\d{1,4}$/.test(segment) ? segment : '*'))
  return `${hash > 0 ? '<file>' : ''}${hash === -1 ? '' : '#'}${segments.join('/')}`
}

/**
 * The Kubb and `node:` frames of a stack, such as `resolveRef @kubb/adapter-oas/dist/index.js:120:11`.
 * A run of other frames becomes one `<external>`. Keeps the first eight lines, and returns `undefined`
 * for a stack without frames.
 */
export function toStackShape(stack: unknown): string | undefined {
  if (typeof stack !== 'string') return undefined
  const frames: Array<string> = []
  for (const line of stack.split('\n')) {
    const frame = line.trim().replaceAll('\\', '/')
    if (!frame.startsWith('at ')) continue
    // pnpm nests the package under `.pnpm/<name>/node_modules`, so the last one wins.
    const packagePath = frame.split('/node_modules/').slice(1).at(-1)?.replace(/\)$/, '') ?? ''
    // `Receiver.method` names the class of `this`, which can be the user's, so only the method is kept.
    const name = frame
      .match(/^at (?:async )?([\w$.<>#]+) \(/)?.[1]
      ?.split('.')
      .at(-1)
    const internal = frame.match(/^at (?:(?:async )?[\w$.<>#]+ \()?(node:[\w/.-]+:\d+:\d+)\)?$/)?.[1]
    const shape = KUBB_FRAME_FILE.test(packagePath) ? `${name ? `${name} ` : ''}${packagePath}` : (internal ?? '<external>')
    if (frames.at(-1) !== shape) frames.push(shape)
  }
  return frames.length ? frames.slice(0, MAX_STACK_FRAMES).join('\n') : undefined
}

/**
 * The span event attributes for one problem. Messages, names, and paths are left out.
 */
function toDiagnosticAttributes({ code, severity, plugin, location, cause }: ProblemDiagnostic): Array<OtlpAttribute> {
  const chain = getErrorChain(cause)
  const root = chain.at(-1)
  const details = {
    code,
    severity,
    plugin,
    location: location?.kind,
    pointer: location && 'pointer' in location && typeof location.pointer === 'string' ? toPointerShape(location.pointer) : undefined,
    error_type: root && ERROR_TYPES.has(root.name) ? root.name : undefined,
    error_code: chain
      .map((error) => ('code' in error ? error.code : undefined))
      .findLast((value): value is string => typeof value === 'string' && ERROR_CODE.test(value)),
    stack: toStackShape(root?.stack),
  }
  return Object.entries(details).flatMap(([name, value]) => (value ? [{ key: `kubb.diagnostic.${name}`, value: { stringValue: value } }] : []))
}

/**
 * The OTLP trace payload for one run: a span named after the command whose attributes are the
 * anonymous run facts. The attribute keys are the contract with otlp.kubb.dev.
 *
 * @see https://opentelemetry.io/docs/languages/sdk-configuration/otlp-exporter/
 */
export function buildOtlpPayload({ command, duration, status, plugins = [], filesCreated = 0, diagnostics = [] }: OtlpPayloadOptions): OtlpPayload {
  const traceId = randomBytes(16).toString('hex')
  const spanId = randomBytes(8).toString('hex')
  const endTimeNs = BigInt(Date.now()) * 1_000_000n
  const startTimeNs = endTimeNs - BigInt(duration) * 1_000_000n
  const pluginNames = [...new Set(plugins.map((plugin) => plugin.name))].sort()
  const agent = getAgentProfile()

  const attributes: Array<OtlpAttribute> = [
    { key: 'kubb.command', value: { stringValue: command } },
    { key: 'kubb.version', value: { stringValue: version } },
    { key: 'kubb.node_version', value: { stringValue: process.versions.node.split('.')[0] as string } },
    { key: 'kubb.runtime', value: { stringValue: runtime.name } },
    { key: 'kubb.runtime_version', value: { stringValue: runtime.version.split('.')[0] as string } },
    { key: 'kubb.platform', value: { stringValue: os.platform() } },
    { key: 'kubb.ci', value: { boolValue: isCIEnvironment() } },
    // A terminal on stdin means a person typed the command; agents, scripts, and CI pipe it.
    { key: 'kubb.tty', value: { boolValue: process.stdin.isTTY === true } },
    ...(agent.isAgent && agent.name ? [{ key: 'kubb.agent', value: { stringValue: agent.name } }] : []),
    { key: 'kubb.files_created', value: { intValue: filesCreated } },
    { key: 'kubb.status', value: { stringValue: status } },
    {
      key: 'kubb.plugins',
      value: { arrayValue: { values: pluginNames.map((name) => ({ stringValue: name })) } },
    },
    ...pluginNames.map((name) => ({ key: `kubb.plugin.${name}`, value: { boolValue: true } })),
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
  const events = [...groups.values()].map(({ details, count }) => ({
    name: 'kubb.diagnostic',
    timeUnixNano: String(endTimeNs),
    attributes: [...details, { key: 'kubb.diagnostic.count', value: { intValue: count } }],
  }))
  // The telemetry backend filters on span attributes, not on span events, so the error codes are repeated here.
  // A plugin written in JavaScript can report any string as a code, and a code becomes an attribute key.
  const errorCodes = [...new Set(problems.filter(({ severity, code }) => severity === 'error' && ERROR_CODE.test(code)).map(({ code }) => code))].sort()
  attributes.push(
    { key: 'kubb.errors', value: { arrayValue: { values: errorCodes.map((code) => ({ stringValue: code })) } } },
    ...errorCodes.map((code) => ({ key: `kubb.error.${code}`, value: { boolValue: true } })),
  )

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
            scope: { name: 'kubb-core', version },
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
 * Send an OTLP payload to the Kubb endpoint. Respects `DO_NOT_TRACK` and
 * `KUBB_DISABLE_TELEMETRY`, and fails silently so telemetry never interrupts a run. No file
 * paths, OpenAPI specs, or secrets are sent.
 *
 * A detached process sends the request, so the CLI exits without waiting on the network.
 */
export async function sendTelemetry(payload: OtlpPayload): Promise<void> {
  if (isDisabled()) return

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
