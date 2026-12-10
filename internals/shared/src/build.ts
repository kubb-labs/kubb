/** Largest build tarball Studio accepts. */
export const MAX_BUILD_BYTES = 50 * 1024 * 1024

/** Metadata part of `POST /v1/builds` (or `POST /api/builds`). The `tarball` part carries the packed package. */
export type BuildUploadMetadata = {
  /**
   * Stable CI identity, such as `gh:<repoId>:<pr>`. Builds with the same `id` share one CI runner, except a build Studio
   * asked a runner for, which Studio files under that runner.
   */
  id: string
  name: string
  /** An exact version, from `--package-version`. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release. */
  version?: string
  /** How to raise the project's last release, from `--bump`. A date project refuses it. */
  bump?: 'patch' | 'minor' | 'major'
  /** The version in the project's package.json. Used as the version when neither `version` nor `bump` is set, and ignored in a date project. */
  packageJsonVersion?: string
  /** The commit the build comes from, so the next one can name it as its base. */
  commit?: string
  /** The `id` of another CI runner, such as the base branch's, to also compare with. */
  baseId?: string
  /** The repository the CI run builds, as `owner/name` on GitHub. Absent on a provider the CLI reads none from. */
  repository?: string
  /** The pull request the CI run belongs to. Absent on a branch run. */
  pullRequestNumber?: number
  /** Content fingerprint per generated file, keyed by path relative to the project root. */
  hashes: Record<string, string>
  peerDependencies: Record<string, string>
}

/** How a build's files differ from an earlier build of the same package. */
export type BuildChanges = {
  /** The build these changes are measured against, `null` when there is none to compare with. */
  base: { id: string; version: string | null; commit?: string; createdAt: string; number?: number } | null
  added: Array<string>
  modified: Array<string>
  deleted: Array<string>
}

/**
 * {@link BuildChanges} against another CI runner. `baseFound` is `false` when Studio has no CI
 * runner with that id yet, and `true` when it has one without a build of this package.
 */
export type BranchBuildChanges = BuildChanges & { baseFound: boolean }

/** Body of `POST /v1/builds/{id}/published`: what CI published for a build it reserved, and where. */
export type BuildPublishedReport = {
  version: string
  /** The sha512 Subresource Integrity of the tarball, as `npm pack` prints it. */
  integrity: string
  /** Where the tarball is, such as an `https://` registry page, `s3://`, or `gs://`. */
  url: string
}

/** Response body of `POST /v1/builds` (or `POST /api/builds`): `{ build: PublishedBuild }`. */
export type PublishedBuild = {
  id: string
  name: string | null
  version: string | null
  integrity: string | null
  runner: { id: string; name: string; slug: string | null }
  /** Readable download path, `/packages/{name}.tgz` on a named build. Where CI published it, for a build it published itself. */
  url: string
  /** Where CI published the tarball itself, such as an npm registry, `s3://`, or `gs://`. Null or absent when Studio stores it. */
  publishedUrl?: string | null
  buildIdUrl: string
  /** Studio page of this build, such as `/kubb-labs/petstore/182`. Absent from a Studio that does not send it. */
  webUrl?: string
  /** The build's sequence number on its CI runner, shown as `#182`. Absent from a Studio that does not send it. */
  number?: number
  createdAt: string
  expiresAt: string
  /** What changed since the previous build of this package on the same CI runner. */
  changes?: BuildChanges
  /** What differs from the latest build of the CI runner `baseId` names. Absent without a base. */
  branchChanges?: BranchBuildChanges
}
