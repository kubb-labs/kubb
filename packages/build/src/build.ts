import { createHash } from 'node:crypto'
import { type BuildUploadMetadata, defaultStudioUrl, hashOf, publicApiUrl, type PublishedBuild } from '@internals/shared'
import { getErrorMessage } from '@internals/utils'
import { type Config, Diagnostics, type Hookable, type KubbHooks } from '@kubb/core'
import { type GeneratedBuild, type GenerateOptions, generate } from './generate.ts'
import { type BuildFiles, pack } from './pack.ts'
import { report, reserve, upload } from './upload.ts'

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

// Studio's answer names the tarball's file and package.json, so only an npm package name and a semver version pass.
const PACKAGE_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

type Hashed = Pick<BuildUploadMetadata, 'hashes' | 'peerDependencies'>
type Fingerprint = Hashed & { files: BuildFiles }
type Packed = Hashed & { tarball: Buffer }

/** A packed build with the name and version Studio reserved for it, for CI to publish itself. */
export type ReservedPackage = {
  tarball: Buffer
  name: string
  version: string
  /** The sha512 Subresource Integrity of `tarball`, as `npm pack` prints it. */
  integrity: string
}

/** Publishes a reserved package with CI's own credentials and answers where it is, such as an npm registry page or `gs://` URL. */
export type PushBuild = (pkg: ReservedPackage, options: { signal?: AbortSignal }) => Promise<{ url: string }>

class Build {
  readonly #url: URL
  readonly #apiKey: string
  readonly #generateOptions: GenerateOptions
  readonly #metadata: Omit<BuildUploadMetadata, 'hashes' | 'peerDependencies'>
  #generated: Promise<GeneratedBuild> | undefined
  #fingerprint: Promise<Fingerprint> | undefined
  #packed: Promise<Packed> | undefined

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

  /**
   * Publishes the build with CI's own credentials, such as to its own npm registry, S3, or Google Cloud Storage. Studio
   * never receives the tarball. Studio reserves the next version, this packs the tarball with that name and version,
   * `push` publishes it and answers where it is, and Studio records that. Resolves with the build Studio recorded. A
   * reservation that is not reported within 15 minutes, such as when `push` throws, fails and frees its version.
   */
  async publishWith(push: PushBuild): Promise<PublishedBuild> {
    const { files, hashes, peerDependencies } = await this.#fingerprinted()
    const signal = this.#generateOptions.signal
    const reserved = await reserve({ url: this.#url, apiKey: this.#apiKey, metadata: { ...this.#metadata, hashes, peerDependencies }, signal })
    const { name, version } = reserved
    if (!name || !version || !PACKAGE_NAME.test(name) || !SEMVER.test(version)) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message:
          name && version ? `Kubb Studio reserved an invalid package name or version: ${name}@${version}` : 'Kubb Studio reserved no package name or version',
        help: 'Try again later.',
      })
    }

    const tarball = await pack({ files, packageInfo: { name, version, peerDependencies } })
    const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`
    // A build canceled while it packed must not start publishing.
    signal?.throwIfAborted()
    const { url } = await push({ tarball, name, version, integrity }, { signal })

    try {
      return await report({ url: this.#url, apiKey: this.#apiKey, id: reserved.id, published: { version, integrity, url }, signal })
    } catch (error) {
      // The package is out already, so a later run that reserves the same version fails to publish it.
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Published ${name}@${version} to ${url}, but Kubb Studio did not record it: ${getErrorMessage(error)}`,
        help: 'Run the build again with a new version, or remove this version from your registry first.',
      })
    }
  }

  #fingerprinted(): Promise<Fingerprint> {
    this.#fingerprint ??= this.generate().then((generated) => {
      // A copy, so the metadata matches the tarball even when a caller changes the generated build after pack().
      const files = { ...generated.files }
      const peerDependencies = { ...generated.peerDependencies }
      const hashes = Object.fromEntries(Object.entries(files).map(([path, content]) => [path, hashOf(content)]))

      return { files, hashes, peerDependencies }
    })

    return this.#fingerprint
  }

  #pack(): Promise<Packed> {
    this.#packed ??= this.#fingerprinted().then(async ({ files, hashes, peerDependencies }) => {
      const tarball = await pack({ files, packageInfo: { ...PLACEHOLDER_PACKAGE, peerDependencies } })

      return { tarball, hashes, peerDependencies }
    })

    return this.#packed
  }
}

export type { Build }

/**
 * Creates a build of the project. `publish()` generates the project, packs it as an npm tarball, and uploads it to
 * Studio's builds route. `generate()` and `pack()` run one step each, and a later step reuses their result.
 * The project needs no tsdown: `@kubb/build` compiles the package's `dist` with its own.
 * Studio names the package after the project and works out the version from `version`, `bump` or `packageJsonVersion`.
 * `publishWith(push)` publishes with CI's own credentials instead, and Studio only records where the build went.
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
