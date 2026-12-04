import dns from 'node:dns'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { getErrorMessage, isPublicAddress, toError } from '@internals/utils'
import { x } from 'tinyexec'
import { Diagnostics } from './diagnostics.ts'
import { host } from './host.ts'
import type { DiagnosticError } from './diagnostics.ts'
import type { Harness } from './harness/Harness.ts'

/**
 * A git `input` split into its parts: `git+<repo>#<ref>:<path>`, where `<ref>:` is optional.
 */
export type GitInput = {
  /** Repository URL passed to `git fetch`, without the `git+` prefix. */
  repo: string
  /** Branch, tag, or commit SHA. `undefined` fetches the default branch. */
  ref: string | undefined
  /** Spec file inside the repository. */
  path: string
}

/** Matches a git `input`: the `git+` prefix npm uses for git dependencies. */
export const gitInputRegExp = /^git\+/i

function gitError(message: string, cause?: unknown): DiagnosticError {
  return new Diagnostics.Error({
    code: Diagnostics.code.gitInputFailed,
    severity: 'error',
    message,
    help: 'Write a git `input` as `git+<repo>#<ref>:<path>`, for example `git+https://github.com/org/api.git#main:specs/openapi.yaml`. Check that `git` is installed and that `git fetch` can reach the repository with your credentials.',
    location: { kind: 'config' },
    cause: cause === undefined ? undefined : toError(cause),
  })
}

/** The repository URL without a user or password, safe to print. */
function redact(repo: string): string {
  if (!URL.canParse(repo)) return repo
  const url = new URL(repo)
  url.username = ''
  url.password = ''
  return url.href
}

/**
 * Splits `git+<repo>#<ref>:<path>` into its parts. Git refs cannot contain `:`, so the first one
 * in the fragment ends the ref. Throws `KUBB_GIT_INPUT_FAILED` when the fragment or path is missing.
 */
export function parseGitInput(input: string): GitInput {
  const hashIndex = input.indexOf('#')
  const repo = input.slice(4, hashIndex === -1 ? undefined : hashIndex)
  const fragment = hashIndex === -1 ? '' : input.slice(hashIndex + 1)
  const colonIndex = fragment.indexOf(':')
  const ref = colonIndex === -1 ? undefined : fragment.slice(0, colonIndex)
  const path = colonIndex === -1 ? fragment : fragment.slice(colonIndex + 1)

  if (!repo || !path || ref === '') {
    throw gitError(`The git \`input\` for ${redact(repo)} has no repository, ref, or spec path after \`#\`.`)
  }

  return { repo, ref, path }
}

/**
 * The `git -c` settings that confine a fetch to https and to `addresses`: the connection goes to
 * the addresses already checked, whatever the host answers to a second lookup, and a redirect to
 * another host is an error. Needs git 2.37 for the pinning.
 *
 * @internal
 */
export function publicFetchConfig({ host, port, addresses }: { host: string; port: string; addresses: Array<string> }): Array<string> {
  const pinned = addresses.map((address) => (net.isIPv6(address) ? `[${address}]` : address)).join(',')
  const config = ['http.followRedirects=false', 'protocol.allow=never', 'protocol.https.allow=always']
  // An IP literal needs no pinning, since git does not look it up.
  if (!net.isIP(host)) config.push(`http.curloptResolve=${host}:${port}:${pinned}`)
  return config.flatMap((setting) => ['-c', setting])
}

async function resolvePublicFetchConfig(repo: string, signal?: AbortSignal): Promise<Array<string>> {
  if (!URL.canParse(repo) || new URL(repo).protocol !== 'https:') {
    throw gitError('A public git `input` must be an https repository URL, not an ssh, git, or file address.')
  }
  const url = new URL(repo)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const isLiteral = net.isIP(host) !== 0
  const addresses = isLiteral ? [host] : (await dns.promises.lookup(host, { all: true })).map(({ address }) => address)
  if (!addresses.length || addresses.some((address) => !isPublicAddress(address))) {
    throw gitError(`${host} is not a public address, so this git \`input\` is not fetched.`)
  }
  if (!isLiteral) {
    const { stdout } = await x('git', ['--version'], { nodeOptions: { signal }, throwOnError: true })
    const [, major = 0, minor = 0] = /(\d+)\.(\d+)/.exec(stdout)?.map(Number) ?? []
    if (major < 2 || (major === 2 && minor < 37)) throw gitError(`Fetching a public git \`input\` needs git 2.37 or newer, found ${stdout.trim()}.`)
  }
  return publicFetchConfig({ host, port: url.port || '443', addresses })
}

/**
 * The `GIT_CONFIG_*` pair that sends an `Authorization` header to `repo`'s origin, numbered after
 * the pairs already in `env`, so the token stays out of the process arguments. Throws
 * `KUBB_GIT_INPUT_FAILED` for a value with a line break, which would add another header.
 */
export function gitAuthEnv(env: NodeJS.ProcessEnv, { repo, authorization }: { repo: string; authorization: string }): Record<string, string> {
  if (/[\r\n]/.test(authorization) || !URL.canParse(repo)) throw gitError('The authorization for a git `input` must be one line, for an https repository.')
  const index = Math.max(0, Number.parseInt(env.GIT_CONFIG_COUNT ?? '', 10) || 0)

  return {
    GIT_CONFIG_COUNT: String(index + 1),
    [`GIT_CONFIG_KEY_${index}`]: `http.${new URL(repo).origin}/.extraheader`,
    [`GIT_CONFIG_VALUE_${index}`]: `Authorization: ${authorization}`,
  }
}

/**
 * Throws `KUBB_ACCESS_REFUSED` when an enforcing harness does not allow `repo`. Git connects on its
 * own, so the harness can only check an http or https repository, and refuses ssh, git, and file ones.
 */
function assertHarnessAllows(repo: string, harness: Harness | undefined): void {
  if (!harness || harness.warnOnly) return
  const isHttp = /^https?:/i.test(repo)
  if (isHttp && harness.allows(repo)) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.accessRefused,
    severity: 'error',
    message: isHttp
      ? `Refused the git repository ${redact(repo)}: the \`net\` rules of this run do not allow its host.`
      : `Refused the git repository ${redact(repo)}: with \`security\` set, a git \`input\` must be an http or https URL.`,
    help: isHttp ? 'To allow the host, add it to `net.allow` in `security`.' : 'Use the https URL of the repository.',
    location: { kind: 'config' },
  })
}

/**
 * Fetches one commit of a git repository into a temporary directory with a shallow `git fetch`,
 * so any host and the user's own git credentials work, and relative `$ref` files resolve.
 * Resolves to the spec path on disk, the checkout `dir`, and a `dispose` that deletes the checkout.
 *
 * With `publicOnly`, the repository must be an https URL on public addresses, the fetch connects to
 * the addresses checked, and it does not follow a redirect. `authorization` adds that header to this
 * fetch only, through {@link gitAuthEnv}. With an enforcing `harness`, a repository that is not http or https,
 * or on a host its `net` rules refuse, throws `KUBB_ACCESS_REFUSED` before anything is fetched. The `ext::`
 * transport, which runs a command, is always off.
 */
export async function checkoutGitInput(
  input: string,
  signal?: AbortSignal,
  { publicOnly = false, authorization, harness }: { publicOnly?: boolean; authorization?: string; harness?: Harness } = {},
): Promise<{ path: string; dir: string; dispose: () => Promise<void> }> {
  const { repo, ref, path } = parseGitInput(input)
  assertHarnessAllows(repo, harness)
  const authEnv = authorization ? gitAuthEnv(host.env(), { repo, authorization }) : {}
  const fetchConfig = publicOnly ? await resolvePublicFetchConfig(repo, signal) : []
  const dir = await mkdtemp(join(tmpdir(), 'kubb-git-'))
  const dispose = () => rm(dir, { recursive: true, force: true })
  const specPath = resolve(dir, path)

  const relativePath = relative(dir, specPath)
  if (relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    await dispose()
    throw gitError(`The spec path "${path}" in the git \`input\` points outside the repository.`)
  }

  const label = `${redact(repo)}${ref ? ` at ${ref}` : ''}`
  // A prompt would hang the run, so git fails instead; credential helpers and SSH keys still work.
  const env = { ...host.env(), ...authEnv, GIT_TERMINAL_PROMPT: '0' }
  // `--end-of-options` keeps a repo or ref that starts with `-` from being read as a git flag.
  const steps = [
    ['init', '--quiet'],
    // Symlinks become plain files, so a link in the repo cannot point the adapter at a file outside it.
    ['config', 'core.symlinks', 'false'],
    ['-c', 'protocol.ext.allow=never', ...fetchConfig, 'fetch', '--quiet', '--depth', '1', '--end-of-options', repo, ref ?? 'HEAD'],
    ['checkout', '--quiet', 'FETCH_HEAD'],
  ]

  try {
    for (const args of steps) {
      const result = await x('git', args, { nodeOptions: { cwd: dir, env, signal }, throwOnError: false })
      if (result.exitCode !== 0) {
        const stderr = result.stderr.replaceAll(repo, redact(repo)).trim()
        throw gitError(`\`git ${args[0]}\` failed for ${label}: ${stderr || `exit code ${result.exitCode}`}`)
      }
    }
  } catch (error) {
    await dispose()
    if (Diagnostics.isError(error)) throw error
    throw gitError(`Cannot run \`git\` for ${label}: ${getErrorMessage(error)}`, error)
  }

  return { path: specPath, dir, dispose }
}
