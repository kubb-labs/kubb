import process from 'node:process'
import { REGISTRY_ID_PATTERN } from '@internals/shared'
import { getErrorMessage, isSecureUrl, toError } from '@internals/utils'
import { checkCompatibility, Diagnostics, type ExtensionManifest, isRegistryEntry, type RegistryArtifact, type RegistryEntry } from '@kubb/core'
import { difference, isLessThan, isValid } from 'verkit'
import { cliHarness } from './harness.ts'

const DEFAULT_REGISTRY = 'https://kubb.dev/registry'

const SUMMARY_MAX_LENGTH = 64

// The message ends up in console and CI logs, so a password in the URL must not.
function withoutCredentials(value: string): string {
  if (!URL.canParse(value)) return '<not a URL>'
  const url = new URL(value)
  url.username = ''
  url.password = ''
  return url.href
}

/** The registry base URL: `KUBB_REGISTRY`, or kubb.dev. */
export function registryUrl(): string {
  const url = process.env.KUBB_REGISTRY || DEFAULT_REGISTRY
  // The registry decides which packages get installed, so plain http is allowed only to this machine.
  if (!URL.canParse(url) || !isSecureUrl(new URL(url)))
    throw new Diagnostics.Error({
      code: Diagnostics.code.insecureUrl,
      severity: 'error',
      message: `KUBB_REGISTRY must be an https URL, or http on localhost, got "${withoutCredentials(url)}".`,
      help: 'Set `KUBB_REGISTRY` to an https URL, or unset it to use https://kubb.dev/registry.',
    })
  return url.replace(/\/+$/, '')
}

/**
 * Turns `owner/slug`, or a bare `slug` meaning `kubb-labs/<slug>`, into a registry id.
 *
 * @throws when the id has another shape, so it never reaches a URL unchecked.
 */
export function toRegistryId(input: string): string {
  if (!REGISTRY_ID_PATTERN.test(input))
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `"${input}" is not a registry id. Use owner/slug, such as kubb-labs/plugin-zod, or a slug, such as plugin-zod.`,
    })
  return input.includes('/') ? input : `kubb-labs/${input}`
}

/** The shortest id `kubb add` and `kubb update` accept: the slug for an official extension, else `owner/slug`. */
export function toShortId(id: string): string {
  return id.startsWith('kubb-labs/') ? id.slice('kubb-labs/'.length) : id
}

/**
 * The row an extension picker shows, as Kubb Studio's pickers do: the short id, `(community)` for an id that keeps
 * its owner, then `text`, such as a description or a version change, when it is not empty.
 *
 * @example
 * `extensionLabel({ id: 'acme/plugin-graphql', text: 'GraphQL operations' })` gives `acme/plugin-graphql (community) · GraphQL operations`
 */
export function extensionLabel({ id, text }: { id: string; text: string }): string {
  const shortId = toShortId(id)
  const community = shortId.includes('/') ? ' (community)' : ''

  return `${shortId}${community}${text ? ` · ${text}` : ''}`
}

export function extensionOption({ id, text }: { id: string; text: string }): { value: string; label: string } {
  return { value: id, label: extensionLabel({ id, text }) }
}

export function byShortId(a: { id: string }, b: { id: string }): number {
  return toShortId(a.id).localeCompare(toShortId(b.id))
}

/**
 * A picker filter that matches the search against the id, display name, and description of the extension an option
 * names. It searches in memory, so typing never waits on the network.
 */
export function extensionFilter(entries: Array<RegistryEntry>): (search: string, option: { value: string }) => boolean {
  const searchText = new Map(entries.map((entry) => [entry.id, `${entry.id} ${entry.manifest.displayName} ${entry.manifest.description}`.toLowerCase()]))

  return (search, option) => searchText.get(option.value)?.includes(search.toLowerCase()) ?? false
}

/**
 * The first sentence of a registry description, cut to 64 characters with `…`.
 */
export function summarize(description: string): string {
  const sentence = description.split(/\.\s/)[0]!.replace(/\.$/, '')

  return sentence.length > SUMMARY_MAX_LENGTH ? `${sentence.slice(0, SUMMARY_MAX_LENGTH - 1).trimEnd()}…` : sentence
}

/** `ids` with each id after the ids `before` returns for it. Ids that do not depend on each other keep their order. */
function inOrder({ ids, before }: { ids: Array<string>; before: (id: string) => Array<string> }): Array<string> {
  const seen = new Set<string>()
  const ordered: Array<string> = []

  function visit(id: string): void {
    if (seen.has(id)) return
    seen.add(id)
    for (const other of before(id)) visit(other)
    ordered.push(id)
  }

  for (const id of ids) visit(id)

  return ordered
}

/** Whether the manifest of `id` names the extension `other` in `dependencies`. */
function needs({ byId, id, other }: { byId: Map<string, RegistryEntry>; id: string; other: string }): boolean {
  const name = byId.get(other)?.manifest.name

  return name !== undefined && (byId.get(id)?.manifest.dependencies?.includes(name) ?? false)
}

/**
 * `ids` with each id after the ids its manifest names in `dependencies`, so `kubb add` adds a plugin before the plugins
 * that need it. Ids that do not depend on each other keep their order.
 */
export function inDependencyOrder({ ids, entries }: { ids: Array<string>; entries: Array<RegistryEntry> }): Array<string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))

  return inOrder({ ids, before: (id) => ids.filter((other) => needs({ byId, id, other })) })
}

/**
 * `ids` with each id after the ids that name it in `dependencies`, so `kubb remove` removes a plugin before the plugins
 * it needs. Ids that do not depend on each other keep their order.
 */
export function inRemovalOrder({ ids, entries }: { ids: Array<string>; entries: Array<RegistryEntry> }): Array<string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))

  return inOrder({ ids, before: (id) => ids.filter((other) => needs({ byId, id: other, other: id })) })
}

/**
 * GETs `url` as JSON. A non-2xx answer or a body that is not JSON returns no `body`.
 * A network error throws with the URL.
 */
async function fetchJSON(url: string): Promise<{ status: number; body?: unknown }> {
  let response: Response
  try {
    response = await cliHarness({ trusted: [url] }).fetch(url, { headers: { accept: 'application/json' } })
  } catch (cause) {
    // A refusal by the security rules already says what to change.
    if (cause instanceof Diagnostics.Error && cause.diagnostic.code === Diagnostics.code.accessRefused) throw cause
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputUnreachable,
      severity: 'error',
      message: `Could not read ${url}: ${getErrorMessage(cause)}`,
      help: 'Check your network connection and that the registry is reachable.',
      cause: toError(cause),
    })
  }
  if (!response.ok) return { status: response.status }
  return { status: response.status, body: await response.json().catch(() => undefined) }
}

/** Fetches the registry index, leaving out entries that fail validation. */
export async function fetchRegistryIndex({ registry }: { registry: string }): Promise<Array<RegistryEntry>> {
  const { status, body } = await fetchJSON(`${registry}/index.json`)
  const index = body as { version?: unknown; extensions?: unknown } | null | undefined
  if (status !== 200 || index?.version !== 1 || !Array.isArray(index.extensions)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `The registry at ${registry} sent an invalid index (HTTP ${status}).`,
      help: 'Try again later, or check that `KUBB_REGISTRY` points at a Kubb registry.',
    })
  }
  return index.extensions.filter(isRegistryEntry)
}

/** What the package manager installs: `<package>@<version>`, or a GitHub release's commit, so the install cannot move with the tag. */
export function installSpec(artifact: RegistryArtifact): string {
  return artifact.kind === 'github' ? `github:${artifact.owner}/${artifact.repo}#${artifact.commit}` : `${artifact.package}@${artifact.version}`
}

/** Why the running Kubb or Node.js version cannot use this extension, or `undefined` when it can. */
export function incompatibility(manifest: ExtensionManifest): string | undefined {
  try {
    checkCompatibility({ name: manifest.name, compatibility: manifest.compatibility })
    return undefined
  } catch (error) {
    return getErrorMessage(error)
  }
}

/**
 * Whether `latest` is newer than `installed`. An unknown installed version counts as outdated, and an
 * invalid `latest` never does.
 */
export function isOutdated({ installed, latest }: { installed: string | undefined; latest: string }): boolean {
  if (!isValid(latest)) return false
  return !installed || !isValid(installed) || isLessThan(installed, latest)
}

/** `major`, `minor`, or `patch` from `installed` to `latest`, or `undefined` when either is unknown or invalid. */
export function bumpOf({ installed, latest }: { installed: string | undefined; latest: string }): 'major' | 'minor' | 'patch' | undefined {
  if (!installed || !isValid(installed) || !isValid(latest)) return undefined
  const kind = difference(installed, latest)
  if (!kind) return undefined
  if (kind.endsWith('major')) return 'major'
  return kind.endsWith('minor') ? 'minor' : 'patch'
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]!
}

/** Words every extension shares, so they never make two ids look alike. */
const COMMON_TOKENS = new Set(['kubb', 'plugin', 'adapter', 'parser'])

/**
 * The ids closest to a mistyped `input`, best first, at most three: those within a few edits of it,
 * or sharing a word such as `zod` in any order. Compares slugs, so the owner may be left out.
 */
export function closestIds({ input, ids }: { input: string; ids: Array<string> }): Array<string> {
  const slug = (id: string) => id.slice(id.indexOf('/') + 1)
  const tokens = new Set(
    slug(input)
      .split('-')
      .filter((token) => !COMMON_TOKENS.has(token)),
  )
  return ids
    .map((id) => ({
      id,
      distance: editDistance(slug(input), slug(id)),
      shared: slug(id)
        .split('-')
        .some((token) => tokens.has(token)),
    }))
    .filter(({ distance, shared }) => shared || distance <= Math.max(2, Math.floor(slug(input).length / 4)))
    .sort((a, b) => Number(b.shared) - Number(a.shared) || a.distance - b.distance)
    .slice(0, 3)
    .map(({ id }) => id)
}
