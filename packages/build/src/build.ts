import { type BuildUploadMetadata, defaultStudioUrl, hashOf, publicApiUrl, type PublishedBuild, secureUrl } from '@internals/shared'
import type { Config, Hookable, KubbHooks } from '@kubb/core'
import { generate } from './generate.ts'
import { pack } from './pack.ts'
import { upload } from './upload.ts'

/** How the upload signs in: an organization CI key, or the token of the runner this project paired as. */
export type BuildAuth =
  | {
      /** Organization CI key, sent as `x-api-key` to the public API. */
      apiKey: string
      runnerToken?: never
    }
  | {
      /** Token of a paired runner, sent as a bearer token to `/api/builds`. The build goes under that runner. */
      runnerToken: string
      apiKey?: never
    }

export type BuildOptions = Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'> &
  BuildAuth & {
    /**
     * Base URL of the Studio instance.
     * @default 'https://kubb.studio'
     */
    studioUrl?: string
    /** Every entry of the project's Kubb config, generated like `kubb generate`. One package holds the output of them all. */
    configs: Array<Config>
    hooks?: Hookable<KubbHooks>
    signal?: AbortSignal
  }

// Studio writes the project's package name and the version it works out into the tarball.
const PLACEHOLDER_PACKAGE = { name: 'kubb-build', version: '0.0.0' }

/**
 * Generates the project, packs it as an npm tarball, and publishes it to Studio's builds route.
 * The project needs no tsdown: `@kubb/build` compiles the package's `dist` with its own.
 * Studio names the package after the project and works out the version from `version`, `bump` or `packageJsonVersion`.
 *
 * @example
 * ```ts
 * const { url } = await build({ apiKey: process.env.KUBB_TOKEN!, configs, id: 'gh:123:pr-4', name: 'acme/api#4', bump: 'minor' })
 * ```
 */
export async function build({ studioUrl = defaultStudioUrl, apiKey, runnerToken, configs, hooks, signal, ...metadata }: BuildOptions): Promise<PublishedBuild> {
  // Resolved first, so a plaintext Studio URL is refused before anything is generated.
  const url = runnerToken ? secureUrl({ studioUrl, path: '/api/builds' }) : publicApiUrl({ studioUrl, path: '/builds' })

  const { files, peerDependencies } = await generate({ configs, hooks, signal })
  const tarball = await pack({ files, packageInfo: { ...PLACEHOLDER_PACKAGE, peerDependencies } })
  const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))
  const auth = runnerToken ? { runnerToken } : { apiKey: apiKey! }

  return upload({ url, ...auth, metadata: { ...metadata, hashes, peerDependencies }, tarball, signal })
}
