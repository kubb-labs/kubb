import { type BuildUploadMetadata, defaultStudioUrl, hashOf, publicApiUrl, type PublishedBuild } from '@internals/shared'
import type { Config, Hookable, KubbHooks } from '@kubb/core'
import { type GeneratedBuild, type GenerateOptions, generate } from './generate.ts'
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

class Build {
  readonly #url: URL
  readonly #apiKey: string
  readonly #generateOptions: GenerateOptions
  readonly #metadata: Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'>
  #generated: Promise<GeneratedBuild> | undefined
  #tarball: Promise<Buffer> | undefined

  constructor({ studioUrl = defaultStudioUrl, apiKey, configs, hooks, signal, ...metadata }: BuildOptions) {
    // Resolved first, so a plaintext Studio URL is refused before anything is generated.
    this.#url = publicApiUrl({ studioUrl, path: '/builds' })
    this.#apiKey = apiKey
    this.#generateOptions = { configs, hooks, signal }
    this.#metadata = metadata
  }

  /** Generates every config entry, as `kubb generate` does. A second call returns the first result. */
  generate(): Promise<GeneratedBuild> {
    this.#generated ??= generate(this.#generateOptions)

    return this.#generated
  }

  /** Packs the generated files with a compiled `dist` into a gzipped npm tarball. Generates first when needed. */
  pack(): Promise<Buffer> {
    this.#tarball ??= this.#pack()

    return this.#tarball
  }

  /** Uploads the tarball to Studio's builds route and resolves with the build Studio stored. Generates and packs first when needed. */
  async publish(): Promise<PublishedBuild> {
    const { files, peerDependencies } = await this.generate()
    const tarball = await this.pack()
    const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))

    return upload({
      url: this.#url,
      apiKey: this.#apiKey,
      metadata: { ...this.#metadata, hashes, peerDependencies },
      tarball,
      signal: this.#generateOptions.signal,
    })
  }

  async #pack(): Promise<Buffer> {
    const { files, peerDependencies } = await this.generate()

    return pack({ files, packageInfo: { ...PLACEHOLDER_PACKAGE, peerDependencies } })
  }
}

export type { Build }

/**
 * Creates a build of the project. `publish()` generates the project, packs it as an npm tarball, and uploads it to
 * Studio's builds route. `generate()` and `pack()` run one step each, and a later step reuses their result.
 * The project needs no tsdown: `@kubb/build` compiles the package's `dist` with its own.
 * Studio names the package after the project and works out the version from `version`, `bump` or `packageJsonVersion`.
 *
 * @example
 * ```ts
 * const build = createBuild({
 *   apiKey: process.env.KUBB_TOKEN!,
 *   configs,
 *   id: 'gh:123:pr-4',
 *   name: 'acme/api#4',
 *   bump: 'minor',
 * })
 * const { url } = await build.publish()
 * ```
 */
export function createBuild(options: BuildOptions): Build {
  return new Build(options)
}
