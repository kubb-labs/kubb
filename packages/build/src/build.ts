import { type BuildUploadMetadata, defaultStudioUrl, hashOf, publicApiUrl, type PublishedBuild } from '@kubb/core/internal'
import type { Config, GitInputOptions, Run } from '@kubb/core'
import { type GeneratedBuild, type GenerateOptions, generate } from './generate.ts'
import { pack } from './pack.ts'
import { upload } from './upload.ts'

export type BuildOptions = Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'> & {
  /**
   * Base URL of the Studio instance.
   * @default 'https://kubb.studio'
   */
  studioUrl?: string | undefined
  /** Organization CI key, sent as `x-api-key`. The project it builds names the package. */
  apiKey: string
  /** Every entry of the project's Kubb config, generated like `kubb generate`. One package holds the output of them all. */
  configs: Array<Config>
  /** Receives the events of the generation, from `createRun` of `@kubb/core`. */
  run?: Run | undefined
  signal?: AbortSignal | undefined
  /**
   * How Kubb fetches a git `input`.
   */
  git?: GitInputOptions | undefined
}

// Studio writes the project's package name and the version it works out into the tarball.
const PLACEHOLDER_PACKAGE = { name: 'kubb-build', version: '0.0.0' }

type Packed = Pick<BuildUploadMetadata, 'hashes' | 'peerDependencies'> & { tarball: Buffer }

class Build {
  readonly #url: URL
  readonly #apiKey: string
  readonly #generateOptions: GenerateOptions
  readonly #metadata: Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'>
  #generated: Promise<GeneratedBuild> | undefined
  #packed: Promise<Packed> | undefined

  constructor({ studioUrl = defaultStudioUrl, apiKey, configs, run, signal, git, ...metadata }: BuildOptions) {
    // Resolved first, so a plaintext Studio URL is refused before anything is generated.
    this.#url = publicApiUrl({ studioUrl, path: '/builds' })
    this.#apiKey = apiKey
    this.#generateOptions = { configs, run, signal, git }
    this.#metadata = metadata
  }

  /** Generates every config entry, as `kubb generate` does. A second call returns the first result. */
  generate(): Promise<GeneratedBuild> {
    this.#generated ??= generate(this.#generateOptions)

    return this.#generated
  }

  /** Packs the generated files with a compiled `dist` into a gzipped npm tarball. Generates first when needed. */
  async pack(): Promise<Buffer> {
    const { tarball } = await this.#pack()

    return tarball
  }

  /** Uploads the tarball to Studio's builds route and resolves with the build Studio stored. Generates and packs first when needed. */
  async publish(): Promise<PublishedBuild> {
    const { tarball, hashes, peerDependencies } = await this.#pack()

    return upload({
      url: this.#url,
      apiKey: this.#apiKey,
      metadata: { ...this.#metadata, hashes, peerDependencies },
      tarball,
      signal: this.#generateOptions.signal,
    })
  }

  #pack(): Promise<Packed> {
    this.#packed ??= this.#createTarball()

    return this.#packed
  }

  async #createTarball(): Promise<Packed> {
    const generated = await this.generate()
    // A copy, so the metadata matches the tarball even when a caller changes the generated build after pack().
    const files = { ...generated.files }
    const peerDependencies = { ...generated.peerDependencies }
    const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))
    const tarball = await pack({ files, packageInfo: { ...PLACEHOLDER_PACKAGE, peerDependencies } })

    return { tarball, hashes, peerDependencies }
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
