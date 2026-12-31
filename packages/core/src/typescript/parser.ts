/**
 * The TypeScript parser Kubb runs on, bundled once so every Kubb package shares one copy.
 * `@kubb/core/parser` re-exports `yuku` as it is. Its native binary comes from the
 * `@yuku-toolchain/*` package of the platform, an optional dependency of `@kubb/core`.
 */
export * from 'yuku'
