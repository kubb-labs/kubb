export const KUBB_CONFIG_FILENAME = 'kubb.config.ts' as const

/** File extensions a Kubb config file may use. */
export const CONFIG_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'] as const

export const KUBB_PACKAGE_NAME = 'kubb' as const

/**
 * The end of a `kubb add` or `kubb update` summary title when only the runtime libraries failed to install.
 * Studio reads it to count the extension as installed.
 */
export const RUNTIME_LIBRARIES_MISSING = 'runtime libraries missing' as const

/**
 * Extensions `kubb` ships at its own version, so they count as installed without being a direct
 * dependency. `constants.test.ts` checks it against the `kubb` package's dependencies.
 */
export const BUNDLED_PACKAGES: ReadonlyArray<string> = ['@kubb/adapter-oas', '@kubb/parser-ts', '@kubb/parser-md', '@kubb/plugin-barrel']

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
