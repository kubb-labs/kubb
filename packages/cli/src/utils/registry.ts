import { stripVTControlCharacters } from 'node:util'
import { BUNDLED_PACKAGES, REGISTRY_ID_PATTERN } from '@internals/shared'
import { describeFetchFailure, getErrorMessage, toError } from '@internals/utils'
import { checkCompatibility, Diagnostics, type ExtensionManifest, isRegistryEntry, type RegistryArtifact, type RegistryEntry } from '@kubb/core'
import { difference, getPrerelease, isLessThan, isValid } from 'verkit'
import { version } from '../../package.json'
import { canProvide } from './capabilities.ts'

/** Where Kubb lists its extensions. */
export const REGISTRY_URL = 'https://kubb.dev/registry'

const NPM_REGISTRY_URL = 'https://registry.npmjs.org'

const SUMMARY_MAX_LENGTH = 64

/** How long one registry request may take, so a server that stops answering does not hang the command. */
const FETCH_TIMEOUT_MS = 60_000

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

/** Fetches the registry index, leaving out entries that fail validation. */
export async function fetchRegistryIndex(): Promise<Array<RegistryEntry>> {
  let response: Response
  try {
    // The registry decides which packages get installed, so a redirect to another host or to plain http is an error.
    response = await fetch(`${REGISTRY_URL}/index.json`, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (cause) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputUnreachable,
      severity: 'error',
      message: `Could not read ${REGISTRY_URL}/index.json: ${describeFetchFailure(cause)}`,
      help: 'Check your network connection and that the registry is reachable.',
      cause: toError(cause),
    })
  }

  const index = (await response.json().catch(() => undefined)) as { version?: unknown; extensions?: unknown } | null | undefined
  if (response.status !== 200 || index?.version !== 1 || !Array.isArray(index.extensions)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `The registry at ${REGISTRY_URL} sent an invalid index (HTTP ${response.status}).`,
      help: 'Try again later.',
    })
  }
  return index.extensions.filter(isRegistryEntry)
}

/** The version of `name` that npm lists under `tag`, and the Kubb versions it supports. `undefined` when npm has none or does not answer. */
async function fetchPublished({ name, tag }: { name: string; tag: string }): Promise<{ version: string; kubb: string } | undefined> {
  try {
    const response = await fetch(`${NPM_REGISTRY_URL}/${name}/${tag}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) return undefined
    const published = (await response.json()) as { version?: unknown; dependencies?: Record<string, unknown> }
    const kubb = published.dependencies?.['@kubb/kit']
    return typeof published.version === 'string' && isValid(published.version) && typeof kubb === 'string' ? { version: published.version, kubb } : undefined
  } catch {
    return undefined
  }
}

/**
 * The registry's extensions at the versions to install. The registry pins stable versions only, so on a Kubb prerelease
 * such as `6.0.0-beta.1`, each `@kubb/*` extension moves to its npm version under the same tag, here `beta`. It keeps
 * its pin when that version is older or does not support the running Kubb.
 */
export async function fetchExtensions(kubbVersion: string = version): Promise<Array<RegistryEntry>> {
  const entries = await fetchRegistryIndex()
  const tag = getPrerelease(kubbVersion)?.[0]
  if (typeof tag !== 'string') return entries

  return Promise.all(
    entries.map(async (entry) => {
      const { artifact, manifest } = entry
      // Only the Kubb team can publish under `@kubb` on npm, so the version needs no registry review.
      if (artifact.kind !== 'npm' || !artifact.package.startsWith('@kubb/')) return entry
      // An extension that ships with `kubb` has the version of `kubb`, and the tag can already point to a newer one.
      const published = await fetchPublished({ name: artifact.package, tag: BUNDLED_PACKAGES.includes(artifact.package) ? kubbVersion : tag })
      if (!published || !isOutdated({ installed: artifact.version, latest: published.version })) return entry

      const next = { ...manifest, compatibility: { ...manifest.compatibility, kubb: published.kubb } }
      return incompatibility(next) ? entry : { ...entry, artifact: { ...artifact, version: published.version }, manifest: next }
    }),
  )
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
const COMMON_TOKENS = new Set(['kubb', 'plugin', 'adapter'])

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
