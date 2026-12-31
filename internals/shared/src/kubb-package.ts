export const KUBB_PACKAGE_NAME = 'kubb' as const

/**
 * Extensions `kubb` ships at its own version, so they count as installed without being a direct
 * dependency. `kubb-package.test.ts` checks it against the `kubb` package's dependencies.
 */
export const BUNDLED_PACKAGES: ReadonlyArray<string> = ['@kubb/adapter-oas']
