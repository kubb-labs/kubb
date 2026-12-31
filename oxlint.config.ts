import { defineConfig } from 'oxlint'

type ImportPattern = { group?: Array<string>; regex?: string; message: string }

/**
 * Packages are layers, lowest first. A package imports only from the layers below its own.
 */
const layers = [
  ['@internals/utils'],
  ['@kubb/ast'],
  ['@kubb/core', '@kubb/renderer-jsx'],
  ['@kubb/kit'],
  ['@kubb/schema-json'],
  ['@kubb/adapter-oas'],
  ['@internals/shared'],
  ['@kubb/studio'],
  ['@kubb/build', '@kubb/cli', '@kubb/sandbox', 'unplugin-kubb'],
  ['kubb'],
]

/**
 * The root of `src` holds `index.ts`, `global.ts`, `testing.ts`, and the files listed here: one per subpath in the
 * package's `exports`, and the top file of a package.
 */
const rootFiles: Record<string, string> = {
  '@kubb/adapter-oas': 'adapter|adapter-options',
  '@kubb/renderer-jsx': 'jsx-runtime|jsx-dev-runtime|render-jsx|kubb-react-element',
  '@kubb/studio': 'protocol',
  'unplugin-kubb': 'astro|esbuild|farm|nuxt|rolldown|rollup|rspack|vite|webpack',
  kubb: 'astro|esbuild|farm|nuxt|rolldown|rollup|rspack|vite|webpack|config|jsx|kit|kubb',
}

const directoryOf = (name: string) => (name.startsWith('@internals/') ? name.slice(1) : `packages/${name.replace('@kubb/', '')}`)

const testFiles = ['**/*.{test,spec}.{ts,tsx}', '**/*.test-d.ts']
const testHelpers = [...testFiles, '**/testing.ts', '**/testing/**', '**/mocks/**']

/**
 * The rules every import follows.
 */
const importPatterns: Array<ImportPattern> = [
  { regex: '^(@kubb|@internals)/[^/]+/(src|dist)(/|$)', message: 'Import a package through its declared exports, not its src or dist folder.' },
  { regex: String.raw`^(\.\./)+([^./][^/]*/)+(src|dist)/`, message: 'Do not reach into another package with a relative path. Import it by name.' },
  {
    regex: String.raw`^\.{1,2}/(.*/)?(types|utils|helpers|constants|shared|common|mocks)\.tsx?$`,
    message: 'Name a file after what it holds, not after its role.',
  },
  { regex: String.raw`^\.{1,2}/(.*/)?(utils|helpers|lib|types|__tests__)/`, message: 'Name a folder after its domain, not after its role.' },
  { regex: String.raw`^\.{1,2}/(.*/)?([^/]*[A-Z][^/]*|[^/_.][^/]*_[^/]*)/`, message: 'Folders are kebab-case.' },
]

/**
 * Only the last `no-restricted-imports` that matches a file applies, so each override carries every pattern for its files.
 */
function restrictImports(files: Array<string>, patterns: Array<ImportPattern>, severity: 'error' | 'warn' = 'error') {
  const noTestHelpers: ImportPattern = {
    regex: String.raw`(^|/)(testing(\.ts|/.*)?|mocks(/.*)?|[^/]+\.(test|spec)\.[a-z]+)$`,
    message: 'Code that ships must not import test helpers (testing.ts, testing/, mocks/, *.test.*).',
  }

  return [
    { files, rules: { 'no-restricted-imports': [severity, { patterns }] } },
    { files, excludeFiles: testHelpers, rules: { 'no-restricted-imports': [severity, { patterns: [...patterns, noTestHelpers] }] } },
  ] as const
}

function packagePatterns(name: string): Array<ImportPattern> {
  const notBelow = layers.slice(layers.findIndex((names) => names.includes(name))).flat()

  return [
    ...importPatterns,
    {
      regex: `^(${notBelow.join('|')})(/|$)`,
      message: `${name} imports its own files with a relative path, and other packages only from the layers below it.`,
    },
  ]
}

export default defineConfig({
  plugins: ['typescript', 'unicorn', 'oxc', 'import', 'promise', 'react', 'vitest'],
  // The root-of-src rule is the only one that oxlint does not have.
  jsPlugins: ['eslint-plugin-check-file'],
  categories: { correctness: 'error', suspicious: 'error', perf: 'error' },
  options: { typeAware: true },
  ignorePatterns: [
    '**/node_modules/**',
    '**/__snapshots__/**',
    '**/schemas/**',
    '**/tests/e2e/schemas/**',
    '**/coverage/**',
    '**/assets/**',
    '**/public/**',
    '**/dist/**',
    '**/artifacts/**',
    '**/.next/**',
    '**/.output/**',
    '**/.nitro/**',
    '**/CHANGELOG.md',
  ],
  rules: {
    'no-shadow-restricted-names': 'off',
    'no-empty-pattern': 'off',
    'no-unsafe-optional-chaining': 'off',
    'no-unused-private-class-members': 'off',
    'no-constructor-return': 'off',
    'typescript/no-this-alias': 'off',
    // These two report on idiomatic code more often than on bugs.
    'typescript/no-unsafe-type-assertion': 'off',
    'typescript/unbound-method': 'off',
    // The automatic JSX runtime needs no React import.
    'react/react-in-jsx-scope': 'off',

    // House rules.
    'no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    'no-else-return': 'error',
    'default-param-last': 'error',
    'prefer-exponentiation-operator': 'error',
    'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
    'react/no-array-index-key': 'error',
    'react/self-closing-comp': 'error',
    'typescript/array-type': ['error', { default: 'generic' }],
    'typescript/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'allow-as-parameter' }],
    'typescript/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
    'typescript/no-explicit-any': 'error',
    'typescript/no-inferrable-types': 'error',
    'typescript/prefer-function-type': 'error',
    'unicorn/prefer-node-protocol': 'error',

    // Structure.
    'no-restricted-imports': ['error', { patterns: importPatterns }],
    'import/no-cycle': 'error',
    'import/no-default-export': 'error',
    'vitest/prefer-importing-vitest-globals': 'error',
    'vitest/consistent-test-filename': ['error', { pattern: String.raw`\.test\.(tsx?|mjs)$`, allTestPattern: String.raw`\.(test|spec)\.[cm]?[jt]sx?$` }],

    // Size limits stay warnings, so no file needs an exception.
    complexity: ['warn', { max: 20 }],
    'max-depth': ['warn', { max: 4 }],
    'max-lines': ['warn', { max: 400, skipBlankLines: true, skipComments: true }],
    'max-lines-per-function': ['warn', { max: 100, skipBlankLines: true, skipComments: true }],
    'max-params': ['warn', { max: 4 }],

    // Rules that still report. Raise each one to `error` once its reports are fixed.
    curly: ['warn', 'multi-line'],
    'no-await-in-loop': 'warn',
    'no-shadow': 'warn',
    'no-underscore-dangle': 'warn',
    'no-unmodified-loop-condition': 'warn',
    'preserve-caught-error': 'warn',
    'import/extensions': ['warn', 'ignorePackages', { checkTypeImports: true }],
    'import/no-duplicates': 'warn',
    'import/no-empty-named-blocks': 'warn',
    'import/no-self-import': 'warn',
    'import/no-unassigned-import': 'warn',
    'oxc/no-map-spread': 'warn',
    'promise/always-return': 'warn',
    'promise/prefer-await-to-then': 'warn',
    'typescript/await-thenable': 'warn',
    'typescript/consistent-return': 'warn',
    'typescript/consistent-type-definitions': ['warn', 'type'],
    'typescript/explicit-module-boundary-types': 'warn',
    'typescript/no-base-to-string': 'warn',
    'typescript/no-extraneous-class': 'warn',
    'typescript/no-floating-promises': 'warn',
    'typescript/no-generated-empty-object-type': 'warn',
    'typescript/no-implied-eval': 'warn',
    'typescript/no-meaningless-void-operator': 'warn',
    'typescript/no-misused-spread': 'warn',
    'typescript/no-redundant-type-constituents': 'warn',
    'typescript/no-unnecessary-boolean-literal-compare': 'warn',
    'typescript/no-unnecessary-template-expression': 'warn',
    'typescript/no-unnecessary-type-arguments': 'warn',
    'typescript/no-unnecessary-type-assertion': 'warn',
    'typescript/no-unnecessary-type-conversion': 'warn',
    'typescript/no-unnecessary-type-parameters': 'warn',
    'typescript/require-array-sort-compare': 'warn',
    'typescript/restrict-template-expressions': 'warn',
    'unicorn/consistent-function-scoping': 'warn',
    'unicorn/no-array-reverse': 'warn',
    'unicorn/no-array-sort': 'warn',
    'unicorn/no-process-exit': 'warn',
    'unicorn/no-useless-fallback-in-spread': 'warn',
    'unicorn/prefer-array-find': 'warn',
    'unicorn/prefer-set-has': 'warn',
    'unicorn/require-module-specifiers': 'warn',
    'unicorn/require-post-message-target-origin': 'warn',
    'vitest/max-nested-describe': ['warn', { max: 2 }],
    'vitest/no-conditional-expect': 'warn',
    'vitest/require-mock-type-parameters': 'warn',
    'vitest/require-to-throw-message': 'warn',
    'vitest/valid-expect': 'warn',
    'vitest/valid-title': ['warn', { disallowedWords: ['should'] }],
  },
  overrides: [
    {
      // Test fixtures build partial or intentionally-invalid mock objects (`{ ... } as GeneratorContext`,
      // `undefined as any`) that a type annotation or `satisfies` cannot express, so assertions and
      // `any` are intentional there. The source rules stay strict.
      files: testFiles,
      rules: {
        'typescript/consistent-type-assertions': 'off',
        'typescript/no-explicit-any': 'off',
        'typescript/explicit-module-boundary-types': 'off',
        'max-lines': 'off',
        'max-lines-per-function': 'off',
        // Tests name an unused variable `_name`, keep a small helper next to its only use, and let `vi.fn()` infer.
        'no-underscore-dangle': 'off',
        'unicorn/consistent-function-scoping': 'off',
        'vitest/require-mock-type-parameters': 'off',
      },
    },
    ...layers.flat().flatMap((name) => restrictImports([`${directoryOf(name)}/**`], packagePatterns(name))),
    // KUB-287: the steps that read a parsed document work on plain data, so a port can replace
    // the loader (upgrade and validate) alone.
    ...restrictImports(
      ['packages/adapter-oas/src/schema/**', 'packages/adapter-oas/src/content/**', 'packages/adapter-oas/src/operation/**'],
      [
        ...packagePatterns('@kubb/adapter-oas'),
        {
          group: ['**/document/upgrade-document.ts', '**/document/validate.ts', '**/document/validate-spec.ts', '**/document/validate-worker.ts'],
          message: 'schema/, content/ and operation/ must not import the document loader (upgrade and validate).',
        },
      ],
    ),
    // Folder direction in adapter-oas: document < schema < content < operation < macros < adapter.
    ...restrictImports(
      ['packages/adapter-oas/src/document/**'],
      [
        ...packagePatterns('@kubb/adapter-oas'),
        {
          group: ['**/schema/**', '**/content/**', '**/operation/**', '**/macros/**'],
          message: 'document/ must not import from schema/, content/, operation/ or macros/.',
        },
      ],
    ),
    // These two still report. Remove them once their imports are fixed.
    ...restrictImports(['packages/core/src/**/*.test.ts'], packagePatterns('@kubb/core'), 'warn'),
    ...restrictImports(['packages/kit/src/index.ts', 'packages/kit/src/**/*.test.ts'], packagePatterns('@kubb/kit'), 'warn'),
    {
      // These two report on correct code: `then` is a JSON Schema keyword here, and a spread copies
      // keys before a loop deletes them or splits a string into code points.
      files: ['{packages,internals}/*/src/**', 'docker/runner/server/**'],
      rules: {
        'unicorn/filename-case': ['error', { case: 'kebabCase' }],
        'unicorn/no-thenable': 'off',
        'unicorn/no-useless-spread': 'off',
      },
    },
    {
      // A component file and its test have the name of the component.
      files: ['{packages,internals}/*/src/**/components/**/*.tsx'],
      rules: {
        'unicorn/filename-case': ['error', { case: 'pascalCase' }],
      },
    },
    {
      // These three are small enough to stay flat.
      files: ['{packages,internals}/*/src/*.{ts,tsx}'],
      excludeFiles: [...testFiles, '**/*.d.ts', '{internals/utils,packages/sandbox,packages/build}/**'],
      rules: {
        'check-file/filename-naming-convention': [
          'error',
          Object.fromEntries(
            layers.flat().map((name) => [`${directoryOf(name)}/src/*`, `@(${['index|global|testing', rootFiles[name]].filter(Boolean).join('|')})`]),
          ),
        ],
      },
    },
    {
      // Tools and bundlers read the default export of these files.
      files: ['**/*.config.{ts,mjs}', 'packages/{kubb,unplugin-kubb}/src/*.ts'],
      rules: {
        'import/no-default-export': 'off',
      },
    },
    {
      // Only an `interface` merges with the declaration in another file.
      files: ['**/*.d.ts', '**/global.ts'],
      rules: {
        'typescript/consistent-type-definitions': 'off',
      },
    },
    {
      // Declaration files describe structural contracts (e.g. the JSX namespace) where `any`
      // is the idiomatic bound for heterogeneous component props.
      files: ['**/*.d.ts'],
      rules: {
        'typescript/no-explicit-any': 'off',
      },
    },
  ],
})
