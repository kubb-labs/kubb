import { isRecord } from '@internals/utils'
import { isValidRange } from 'verkit'
import type { ExtensionKind } from './extension.ts'
import { manifestSchema, packageNameSchema, registryEntrySchema, registryReleaseSchema } from './manifestSchema.ts'

/** A value that survives `JSON.stringify` and `JSON.parse` unchanged. */
export type JSONValue = string | number | boolean | null | Array<JSONValue> | { [key: string]: JSONValue }

/**
 * One form field Studio renders for an extension. It edits the value at `path` in the options
 * object the user passes to the factory.
 */
export type ExtensionManifestOption = {
  /** Stable UI key, unique within the manifest. */
  key: string
  /** Where the value lives, such as `['output', 'path']`. */
  path: Array<string>
  label: string
  description?: string
  type: 'select' | 'boolean' | 'text' | 'number' | 'list'
  /** The extension's runtime default, shown when the option is unset. */
  default?: JSONValue
  /** For `select`. A choice with value `null` leaves the option unset. */
  choices?: Array<{ label?: string; value: JSONValue }>
  /** For `boolean`: the value written for `true`, `true` when unset. */
  trueValue?: JSONValue
  /** For `boolean`: the value written for `false`, `false` when unset. */
  falseValue?: JSONValue
  /** For `list`: template for each entry, where every `"$item"` string is replaced by the entry. */
  item?: JSONValue
  /** For `list`: upper-case each entry before writing it. */
  itemCase?: 'upper'
}

/** Something an extension gives the other extensions in a config, such as the operation types of `plugin-ts`. */
export type ExtensionManifestCapability = {
  name: string
  /** Option values that must all hold, by option `key`, such as `{ "inferred": true }`. An unset option counts as its `default`. */
  when?: Record<string, JSONValue>
}

/**
 * The `kubb-extension.json` file an extension package ships at its root. Studio, the kubb.dev
 * registry, and `kubb add` read it.
 */
export type ExtensionManifest = {
  $schema?: string
  kind: ExtensionKind
  /** Equals the extension's `meta.name`. */
  name: string
  /** The factory export users call in `kubb.config.ts`, such as `pluginZod`. */
  export: string
  displayName: string
  description: string
  category?: string
  icon?: { light: string; dark?: string }
  /** HTTPS image or video URLs. */
  media?: Array<string>
  tags?: Array<string>
  docs?: string
  /** People who maintain the extension, shown on its kubb.dev page. */
  maintainers?: Array<{ name: string; github?: string }>
  /** Names of the extensions that must be in the same config, such as `['plugin-ts']`. */
  dependencies?: Array<string>
  /** Names of the extensions used when they are in the config, or needed only for some option values, such as `['plugin-faker']`. */
  optionalDependencies?: Array<string>
  /** What the extension gives the others. Entries with the same `name` are alternatives: one whose `when` holds is enough. */
  provides?: Array<ExtensionManifestCapability>
  /** Names of the capabilities the extension needs from any other extension in the config, such as `['types']`. */
  requires?: Array<string>
  /**
   * npm packages the generated code imports at runtime, with the semver range it supports, such as
   * `{ "zod": "^4.0.0" }`. `kubb add`, `kubb init`, and `kubb update` install the ones the project lacks as
   * regular dependencies.
   */
  runtimeDependencies?: Record<string, string>
  compatibility?: { kubb?: string; node?: string }
  /** Plugins only: `client` ships the HTTP client runtime, `consumer` calls one but ships none. */
  role?: 'client' | 'consumer'
  /** The extension is in beta: it works, but its options and output can still change in a minor release. */
  beta?: boolean
  options?: Array<ExtensionManifestOption>
}

/** What `kubb add` installs: a reviewed npm version, or a GitHub release tag and the commit it points to. */
export type RegistryArtifact =
  | {
      kind: 'npm'
      package: string
      version: string
      /** The `sha512-<base64>` integrity of the tarball the registry reviewed. Older registries leave it out. */
      integrity?: string
    }
  | {
      kind: 'github'
      /** The `name` in the root `package.json`, so the package installs under this name. */
      package: string
      /** The release version, equal to `tag` without a leading `v`. */
      version: string
      owner: string
      repo: string
      tag: string
      /** The full commit SHA the tag points to. */
      commit: string
    }

/** One extension in a registry's `index.json`. */
export type RegistryEntry = {
  /** `<owner>/<slug>`, such as `kubb-labs/plugin-zod`. */
  id: string
  kind: ExtensionKind
  type: 'official' | 'community'
  artifact: RegistryArtifact
  repository?: { url: string }
  manifest: ExtensionManifest
  /**
   * The approved versions a client can install, newest first, starting with `artifact`. Left out
   * when `artifact` is the only one. Check each with `isRegistryRelease` before use.
   */
  releases?: Array<RegistryRelease>
  stats?: { downloads?: number; weekly?: number; stars?: number }
  submittedAt: string
  publishedAt: string
  reviewedAt: string
}

/** One approved version of an extension, with the `compatibility` that version's manifest declares. */
export type RegistryRelease = {
  artifact: RegistryArtifact
  compatibility?: ExtensionManifest['compatibility']
}

/** The registry's `index.json`. */
export type RegistryIndex = { version: 1; generatedAt: string; extensions: Array<RegistryEntry> }

/** One `docs/guides/<id>.md`: `id` is the file name, `title` its `#` heading, `description` the first paragraph. */
export type RegistryGuide = {
  id: string
  title: string
  description: string
  content: string
}

/** The registry's `<owner>/<slug>.json`: an entry plus the Markdown docs its pinned version ships. */
export type RegistryDetail = RegistryEntry & { overview: string | null; options?: string | null; guides?: Array<RegistryGuide> }

/** Serializes with sorted object keys, so equal JSON values give equal strings whatever their key order. */
const canonicalJSON = (value: unknown) =>
  JSON.stringify(value, (_key, item: unknown) =>
    isRecord(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  )

/**
 * Whether `name` is a valid npm package name, such as `@kubb/plugin-ts`. Rejects paths, URLs,
 * `node:` specifiers, and names that start with `-`, so the result is safe to pass to `import()` or
 * a package manager.
 */
export function isPackageName(name: unknown): name is string {
  return packageNameSchema.safeParse(name).success
}

/**
 * What is wrong with a well-formed manifest, beyond its shape: option keys are unique, a select has
 * choices, a select's default is one of its choice values, every `runtimeDependencies` value is a
 * semver range, not a tag such as `4next`, and every `when` key of a `provides` entry is an option. Empty when they pass. The registry runs it after the JSON
 * Schema, so it refuses what the CLI would skip.
 */
export function manifestProblems({ options = [], runtimeDependencies = {}, provides = [] }: ExtensionManifest): Array<string> {
  const seen = new Set<string>()
  const optionProblems = options.flatMap((option) => {
    const problems = seen.has(option.key) ? [`option "${option.key}" is declared more than once`] : []
    seen.add(option.key)
    if (option.type !== 'select') return problems
    if (!option.choices?.length) return [...problems, `option "${option.key}" is a select without choices`]
    const knownDefault = !('default' in option) || option.choices.some((choice) => canonicalJSON(choice.value) === canonicalJSON(option.default))
    return knownDefault ? problems : [...problems, `option "${option.key}" has a default that is not one of its choices`]
  })
  const rangeProblems = Object.entries(runtimeDependencies)
    .filter(([, range]) => !isValidRange(range))
    .map(([name, range]) => `runtime dependency "${name}" has "${range}", which is not a semver range`)

  const capabilityProblems = provides.flatMap((capability) =>
    Object.keys(capability.when ?? {})
      .filter((key) => !seen.has(key))
      .map((key) => `capability "${capability.name}" depends on "${key}", which is not an option`),
  )

  return [...optionProblems, ...rangeProblems, ...capabilityProblems]
}

/**
 * Checks a parsed `kubb-extension.json` or a registry response before Kubb or Studio uses it: every
 * field's shape (including option paths that cannot reach a prototype), and `manifestProblems`. A
 * malformed manifest is skipped instead of trusted.
 */
export function isExtensionManifest(value: unknown): value is ExtensionManifest {
  return manifestSchema.safeParse(value).success && manifestProblems(value as ExtensionManifest).length === 0
}

/**
 * Checks one entry of a registry's `index.json` or `<owner>/<slug>.json`: a full `<owner>/<slug>` id,
 * an npm or GitHub artifact pinned to a valid version, and a valid manifest of the entry's kind.
 */
export function isRegistryEntry(value: unknown): value is RegistryEntry {
  const { success, data } = registryEntrySchema.safeParse(value)

  return success && isExtensionManifest(data.manifest) && data.manifest.kind === data.kind
}

/**
 * Checks one of `entry.releases` before a client installs it: a valid pin of the same package, and
 * for a GitHub release the same repository, so a registry cannot swap in another package through a
 * release. Compatibility ranges must be strings.
 */
export function isRegistryRelease({ release, entry }: { release: unknown; entry: Pick<RegistryEntry, 'artifact'> }): boolean {
  const { success, data } = registryReleaseSchema.safeParse(release)
  if (!success) return false
  const { artifact } = data
  if (artifact.kind !== entry.artifact.kind || artifact.package !== entry.artifact.package) return false
  return artifact.kind !== 'github' || entry.artifact.kind !== 'github' || (artifact.owner === entry.artifact.owner && artifact.repo === entry.artifact.repo)
}
