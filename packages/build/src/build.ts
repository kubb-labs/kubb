import { type BuildUploadMetadata, defaultStudioUrl, hashOf, publicApiUrl, type PublishedBuild } from '@internals/shared'
import type { Config, Hookable, KubbHooks } from '@kubb/core'
import { generate } from './generate.ts'
import { pack } from './pack.ts'
import { upload } from './upload.ts'

export type BuildOptions = Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'> & {
  /**
   * Base URL of the Studio instance.
   * @default 'https://kubb.studio'
   */
  studioUrl?: string
  /** Organization CI key, sent as `x-api-key`. The project it builds names the package. */
  apiKey: string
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
export async function build({ studioUrl = defaultStudioUrl, apiKey, configs, hooks, signal, ...metadata }: BuildOptions): Promise<PublishedBuild> {
  // Resolved first, so a plaintext Studio URL is refused before anything is generated.
  const url = publicApiUrl({ studioUrl, path: '/builds' })

  const { files, peerDependencies } = await generate({ configs, hooks, signal })
  const tarball = await pack({ files, packageInfo: { ...PLACEHOLDER_PACKAGE, peerDependencies } })
  const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))
  return upload({ url, apiKey, metadata: { ...metadata, hashes, peerDependencies }, tarball, signal })
}
