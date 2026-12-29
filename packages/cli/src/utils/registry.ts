import process from 'node:process'
import { stripVTControlCharacters } from 'node:util'
import { REGISTRY_ID_PATTERN } from '@internals/shared'
import { getErrorMessage, isSecureUrl, toError } from '@internals/utils'
import {
  checkCompatibility,
  Diagnostics,
  type ExtensionManifest,
  isRegistryEntry,
  isRegistryRelease,
  type RegistryArtifact,
  type RegistryEntry,
  type RegistryRelease,
} from '@kubb/core'
import { difference, isLessThan, isValid } from 'verkit'
import { canProvide } from './capabilities.ts'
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

/** Whether `id` names a community extension: one whose owner is not `kubb-labs`. */
export function isCommunityId(id: string): boolean {
  return toShortId(id).includes('/')
}

/**
 * The picker row for an extension: the short id, `(community)` for an id that keeps its owner, then `text`, such as a
 * description or a version change, when it is not empty.
 */
export function extensionOption({ id, text }: { id: string; text: string }): { value: string; label: string } {
  const shortId = toShortId(id)
  const community = isCommunityId(id) ? ' (community)' : ''

  return { value: id, label: `${shortId}${community}${text ? ` · ${text}` : ''}` }
}

export function byShortId(a: { id: string }, b: { id: string }): number {
  return toShortId(a.id).localeCompare(toShortId(b.id))
}

/** Whether every one of `words`, in lower case, appears in the entry's id, package, display name, or description. */
export function isRegistryMatch({ entry, words }: { entry: RegistryEntry; words: Array<string> }): boolean {
  const fields = [entry.id, entry.artifact.package, entry.manifest.displayName, entry.manifest.description].map((field) => field.toLowerCase())

  return words.length > 0 && words.every((word) => fields.some((field) => field.includes(word)))
}

/** Splits a search into lower-case words. */
export function searchWords(query: string): Array<string> {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
}

/**
 * The first sentence of a registry description, cut to 64 characters with `…`. Community authors write it, so terminal
 * escape codes and other control characters are dropped before it is printed.
 */
export function summarize(description: string): string {
  const clean = stripVTControlCharacters(description).replace(/\p{Cc}/gu, ' ')
  const sentence = clean.split(/\.\s/)[0]!.replace(/\.$/, '')

  return sentence.length > SUMMARY_MAX_LENGTH ? `${sentence.slice(0, SUMMARY_MAX_LENGTH - 1).trimEnd()}…` : sentence
}

/**
 * `ids` with each id after the ids it needs: the ones its manifest names in `dependencies`, and the ones that list a
 * capability it `requires`. `kubb add` uses it to add a plugin before the plugins that need it. With `dependentsFirst`,
 * each id comes after the ids that need it instead, for `kubb remove`. Ids that do not depend on each other keep their order.
 */
export function inDependencyOrder({
  ids,
  entries,
  dependentsFirst = false,
}: {
  ids: Array<string>
  entries: Array<RegistryEntry>
  dependentsFirst?: boolean
}): Array<string> {
  const manifests = new Map(entries.map((entry) => [entry.id, entry.manifest]))
  const needs = (id: string, other: string) => {
    const manifest = manifests.get(id)
    const provider = manifests.get(other)
    if (!manifest || !provider) return false

    return (manifest.dependencies?.includes(provider.name) ?? false) || (manifest.requires ?? []).some((name) => canProvide({ manifest: provider, name }))
  }
  const seen = new Set<string>()
  const ordered: Array<string> = []

  function visit(id: string): void {
    if (seen.has(id)) return
    seen.add(id)
    for (const other of ids) if (dependentsFirst ? needs(other, id) : needs(id, other)) visit(other)
    ordered.push(id)
  }

  for (const id of ids) visit(id)

  return ordered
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

/**
 * Fetches the registry index, leaving out entries that fail validation. Each entry pins the newest
 * release the running Kubb and Node.js versions can use, see `toCompatibleRelease`.
 */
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
  return index.extensions.filter(isRegistryEntry).map(toCompatibleRelease)
}

/**
 * The entry pinned to the newest of its `releases` that the running Kubb and Node.js versions can
 * use, with that release's `compatibility` in the manifest. The entry stays pinned as it is when its
 * own pin fits or no release fits. Releases that fail `isRegistryRelease` are dropped, so later reads
 * see only valid ones. The rest of the manifest describes the newest version, so options can differ
 * in an older one.
 */
export function toCompatibleRelease(entry: RegistryEntry): RegistryEntry {
  const { releases: listed, ...rest } = entry
  const releases = Array.isArray(listed) ? listed.filter((release) => isRegistryRelease({ release, entry })) : []
  const checked = releases.length ? { ...rest, releases } : rest
  if (!releases.length || !incompatibility(entry.manifest)) return checked
  const release = releases.find((candidate) => !incompatibility({ ...entry.manifest, compatibility: candidate.compatibility }))
  if (!release) return checked

  return { ...checked, artifact: release.artifact, manifest: { ...entry.manifest, compatibility: release.compatibility } }
}

/**
 * The newest release of an entry that `toCompatibleRelease` moved to an older one, and why it was
 * skipped, such as `"plugin-zod" requires Kubb >=5.45.0, but 5.20.0 is running.`. `undefined` when the
 * entry pins its newest release. Reads releases that `toCompatibleRelease` checked.
 */
export function skippedRelease(entry: RegistryEntry): { release: RegistryRelease; reason: string } | undefined {
  const newest = entry.releases?.[0]
  if (!newest || newest.artifact.version === entry.artifact.version) return undefined
  const reason = incompatibility({ ...entry.manifest, compatibility: newest.compatibility })

  return reason ? { release: newest, reason } : undefined
}

/**
 * Checks each npm artifact against the integrity the project's registry lists for it, before the
 * package manager installs it. Throws `KUBB_INTEGRITY_MISMATCH` when a hash differs, so a mirror
 * cannot serve another tarball than the reviewed one; the package manager then checks the download
 * against the same hash. Skips an artifact without `integrity`, which an older registry leaves out,
 * and returns the specs whose hash could not be read, so the caller can warn.
 */
export async function verifyIntegrity({
  artifacts,
  lookup,
  installed = false,
}: {
  artifacts: Array<RegistryArtifact>
  /** Reads the hash from the project's registry, such as `PackageManager.integrity`, or after an install from the lockfile. */
  lookup: (spec: string) => Promise<string | undefined>
  /** `true` when `lookup` reads what was installed, which changes the mismatch message. */
  installed?: boolean
}): Promise<{ unverified: Array<string> }> {
  const pinned = artifacts.flatMap((artifact) =>
    artifact.kind === 'npm' && typeof artifact.integrity === 'string' ? [{ spec: installSpec(artifact), integrity: artifact.integrity }] : [],
  )
  const listed = await Promise.all(pinned.map(({ spec }) => lookup(spec)))
  const mismatch = pinned.find(({ integrity }, index) => listed[index] !== undefined && listed[index] !== integrity)
  if (mismatch)
    throw new Diagnostics.Error({
      code: Diagnostics.code.integrityMismatch,
      severity: 'error',
      message: installed
        ? `The lockfile records another tarball for ${mismatch.spec} than the one the Kubb extension registry reviewed.`
        : `The package registry lists another tarball for ${mismatch.spec} than the one the Kubb extension registry reviewed, so it was not installed.`,
      help: installed
        ? 'Remove the package, then check the registry in your `.npmrc` or package manager config. A mirror or proxy may serve a changed package.'
        : 'Check the registry in your `.npmrc` or package manager config. A mirror or proxy may serve a changed package.',
    })

  return { unverified: pinned.filter((_, index) => listed[index] === undefined).map(({ spec }) => spec) }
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
