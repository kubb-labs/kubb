import { hostname } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { createSpinner, isRichOutput, logStep } from '@kubb/core/internal/terminal'
import { Diagnostics } from '@kubb/core'
import { PAIRING_CODE_PREFIX, pairRunner, PairingCanceledError, redeemPairingCode } from '../pairing/pairing.ts'
import { generateRunnerKey } from '../pairing/runner-key.ts'
import { CredentialStore, type Credentials } from './credentials.ts'
import { copyToClipboard } from './copy-to-clipboard.ts'
import { openInBrowser } from './open-in-browser.ts'
import type { StudioOptions } from './run-studio.ts'

export type LoginOptions = {
  /**
   * Aborting this cancels an in-flight pairing request or poll and rejects with
   * {@link PairingCanceledError}. Wired to `kubb studio`'s shutdown signal, so Ctrl+C during
   * pairing cancels it instead of leaving the poll running.
   */
  signal?: AbortSignal | undefined
  /**
   * Credentials from before this login. When the fresh pairing resolves to the same runner on the
   * same Studio, its saved project permissions carry forward instead of being asked again.
   * Left out for an explicitly requested `kubb studio pair`, which always starts clean.
   */
  previousCredentials?: Credentials | undefined
}

/**
 * Pairs this machine with Studio and stores the resulting token.
 *
 * The CLI holds a code and the browser approves it, rather than the user copying a token out of
 * the UI. The token comes back over the CLI's own HTTPS POST, so it never lands in a URL, a
 * server log, or a `Referer` header.
 */
export async function login({ studioUrl, autoOpen }: StudioOptions, { signal, previousCredentials }: LoginOptions = {}): Promise<Credentials> {
  const spinner = createSpinner()
  // A retry notice stays on screen a while before the countdown takes the line back.
  let retryUntil = 0
  // The spinner only starts once a code is shown.
  let waiting = false
  let countdown: NodeJS.Timeout | undefined
  const store = new CredentialStore()

  try {
    const privateKey = generateRunnerKey()
    const { token, runner, organization } = await pairRunner({
      studioUrl,
      type: 'local',
      name: path.basename(process.cwd()),
      hostname: hostname(),
      machineId: await store.machineId(),
      privateKey,
      signal,
      onCode: (session) => {
        logStep(
          [
            'Pair this machine',
            `${styleText('dim', 'Open')}   ${styleText('cyan', session.verification_uri)}`,
            `${styleText('dim', 'Code')}   ${styleText('bold', session.user_code)}`,
          ].join('\n'),
        )

        if (autoOpen) {
          openInBrowser(session.verification_uri_complete)
        }

        // Same fallback as the poll in `pairRunner`, so the countdown ends when polling does.
        const deadline = Date.now() + (session.expires_in > 0 ? session.expires_in : 600) * 1000
        let copied = false
        const waitingText = () =>
          `Waiting for approval  ${styleText('dim', `expires in ${formatCountdown(deadline - Date.now())}${copied ? ' · code copied' : ''} · ctrl+c to cancel`)}`
        clearInterval(countdown)
        spinner.start(waitingText())
        waiting = true
        // Plain output prints every message, so only an animated spinner ticks.
        if (isRichOutput()) countdown = setInterval(() => Date.now() > retryUntil && spinner.message(waitingText()), 1000)
        // Not awaited: the code shows at once, and the spinner picks up the copy when it lands.
        const copy = async () => {
          copied = await copyToClipboard(session.user_code)
        }
        void copy()
      },
      onRetry: (error) => {
        retryUntil = Date.now() + 5000
        spinner.message(`Could not reach Kubb Studio, retrying: ${error.message}`)
      },
    })
    clearInterval(countdown)
    spinner.stop(`Paired as ${runner.name}${organization?.slug ? ` · org ${organization.slug}` : ''}`)

    const paired: Credentials = {
      studioUrl,
      token,
      issuedAt: new Date().toISOString(),
      privateKey,
      runnerId: runner.id,
      runnerSlug: runner.slug,
      ...(organization?.slug ? { organizationSlug: organization.slug } : {}),
    }
    const credentials = await store.update((stored) => {
      // Read under the lock, so permissions saved while the pairing waited are kept.
      const previous = stored ?? previousCredentials
      const keepsIdentity = previous?.studioUrl === studioUrl && previous.runnerId === runner.id
      return { ...paired, ...(keepsIdentity && previous.projects ? { projects: previous.projects } : {}) }
    })

    console.log(`Token stored in ${await store.tokenLocation()}`)
    const tip = await store.keychainTip()
    if (tip) console.log(tip)

    return credentials
  } catch (error) {
    clearInterval(countdown)
    if (waiting) {
      spinner.stop(error instanceof PairingCanceledError ? 'Pairing canceled' : 'Pairing failed')
    }
    throw error
  }
}

/**
 * The environment variable an MCP client sets to a one-time pairing code from `kubb_start_runner`.
 * It is read from the environment, so the code never shows in the process list.
 */
export const PAIRING_CODE_ENV = 'KUBB_STUDIO_PAIRING_CODE'

/**
 * Takes the pairing code out of the environment, so a background worker, a reconnect, or a child
 * process never sends a spent code again. Resolves `undefined` when none is set.
 */
export function takePairingCode(): string | undefined {
  const code = process.env[PAIRING_CODE_ENV]?.trim()
  delete process.env[PAIRING_CODE_ENV]
  if (!code) return undefined
  if (!code.startsWith(PAIRING_CODE_PREFIX)) {
    // The value is not echoed: it may be a secret set in the wrong variable.
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `${PAIRING_CODE_ENV} is not a Kubb Studio pairing code. Codes start with \`${PAIRING_CODE_PREFIX}\`.`,
      help: 'Ask the MCP client for a new code with the kubb_start_runner tool.',
    })
  }
  return code
}

/**
 * Pairs this machine with a one-time code from an MCP client and stores the token. No person
 * approves it and no browser opens. Studio answers at once, so a refused code fails the run.
 */
export async function redeemPairing(
  { studioUrl }: Pick<StudioOptions, 'studioUrl'>,
  { pairingCode, signal }: { pairingCode: string; signal?: AbortSignal | undefined },
): Promise<Credentials> {
  const store = new CredentialStore()
  const privateKey = generateRunnerKey()
  const { token, runner, organization, expiresIn } = await redeemPairingCode({
    studioUrl,
    pairingCode,
    name: path.basename(process.cwd()),
    machineId: await store.machineId(),
    privateKey,
    signal,
  })
  const issuedAt = Date.now()
  const paired: Credentials = {
    studioUrl,
    token,
    issuedAt: new Date(issuedAt).toISOString(),
    expiresAt: new Date(issuedAt + expiresIn * 1000).toISOString(),
    pairedWith: 'code',
    privateKey,
    runnerId: runner.id,
    runnerSlug: runner.slug,
    ...(organization?.slug ? { organizationSlug: organization.slug } : {}),
  }
  // Pairing again from the same client and machine finds the same runner, so its saved permissions carry forward.
  const credentials = await store.update((stored) => {
    const keepsIdentity = stored?.studioUrl === studioUrl && stored.runnerId === runner.id
    return { ...paired, ...(keepsIdentity && stored.projects ? { projects: stored.projects } : {}) }
  })

  logStep(`Paired as ${runner.name}${organization?.slug ? ` · org ${organization.slug}` : ''} with a pairing code`)
  console.log(`Token stored in ${await store.tokenLocation()}`)
  const tip = await store.keychainTip()
  if (tip) console.log(tip)

  return credentials
}

/** Time left on a pairing code as `m:ss`, never below `0:00`. */
function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
