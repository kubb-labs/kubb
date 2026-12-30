export const KUBB_CONFIG_FILENAME = 'kubb.config.ts' as const

/** File extensions a Kubb config file may use. */
export const CONFIG_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'] as const

export const KUBB_PACKAGE_NAME = 'kubb' as const

/**
 * The exit codes every command shares. A signal exits with 128 plus its number, as the shell reports it.
 */
export const exitCode = {
  failure: 1,
  usage: 2,
  /** The extensions are installed and only their runtime libraries are not. Studio counts it as installed. */
  librariesMissing: 3,
  sigint: 130,
  sigterm: 143,
} as const satisfies Record<string, number>

/**
 * Extensions `kubb` ships at its own version, so they count as installed without being a direct
 * dependency. `constants.test.ts` checks it against the `kubb` package's dependencies.
 */
export const BUNDLED_PACKAGES: ReadonlyArray<string> = ['@kubb/adapter-oas', '@kubb/plugin-barrel']

export const initDefaults = {
  inputPath: './openapi.yaml',
  outputPath: './src/gen',
  plugins: ['plugin-ts'],
} as const

const REGISTRY_SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*'

/**
 * A Kubb registry id: `owner/slug`, or a bare `slug` for an official extension. A value that starts
 * with `-` or holds a path segment never matches, so it cannot reach a URL or a CLI as a flag.
 */
export const REGISTRY_ID_PATTERN = new RegExp(`^${REGISTRY_SLUG}(\\/${REGISTRY_SLUG})?$`)
