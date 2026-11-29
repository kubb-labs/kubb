import process from 'node:process'
import { isCIEnvironment } from '@internals/utils'
import { createHarness, type Harness } from '@kubb/core'

/**
 * Where the CLI posts anonymous telemetry.
 */
export const TELEMETRY_URL = 'https://otlp.kubb.dev'

function isOptedOut(): boolean {
  return ['DO_NOT_TRACK', 'KUBB_DISABLE_TELEMETRY'].some((name) => ['1', 'true'].includes(process.env[name] ?? ''))
}

/**
 * The harness for the requests the CLI makes itself: the version check, the extension registry, and telemetry.
 * `DO_NOT_TRACK` and `KUBB_DISABLE_TELEMETRY` deny the telemetry host. `trusted` are URLs the user set, such as
 * `KUBB_REGISTRY`, whose hosts are allowed.
 */
export function cliHarness({ trusted = [] }: { trusted?: Array<string> } = {}): Harness {
  const net = {
    allow: trusted.map((url) => new URL(url).host),
    deny: isOptedOut() ? [new URL(TELEMETRY_URL).host] : [],
    // The global `fetch` these requests used before went through the proxy only with this variable set.
    proxy: process.env.NODE_USE_ENV_PROXY === '1',
  }

  return createHarness({ root: process.cwd(), security: { default: { net } } }, { kind: isCIEnvironment() ? 'ci' : 'cli' })
}
