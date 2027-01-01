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
  '@kubb/ast': 'ast',
  '@kubb/renderer-jsx': 'jsx-runtime|jsx-dev-runtime|render-jsx|kubb-react-element',
  '@kubb/studio': 'protocol',
  kubb: 'astro|esbuild|farm|nuxt|rolldown|rollup|rspack|vite|webpack|config|jsx|kit',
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
]

/**
 * Only the last `no-restricted-imports` that matches a file applies, so each override carries every pattern for its files.
 */
function restrictImports(files: Array<string>, patterns: Array<ImportPattern>, excludeFiles: Array<string> = []) {
  const noTestHelpers: ImportPattern = {
    regex: String.raw`(^|/)(testing(\.ts|/.*)?|mocks(/.*)?|[^/]+\.(test|spec)\.[a-z]+)$`,
    message: 'Code that ships must not import test helpers (testing.ts, testing/, mocks/, *.test.*).',
  }

  return [
    { files, excludeFiles, rules: { 'no-restricted-imports': ['error', { patterns }] } },
    { files, excludeFiles: [...excludeFiles, ...testHelpers], rules: { 'no-restricted-imports': ['error', { patterns: [...patterns, noTestHelpers] }] } },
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
  // The file and folder name rules that oxlint does not have.
  jsPlugins: ['eslint-plugin-check-file'],
  categories: { correctness: 'error', suspicious: 'error', perf: 'error' },
  // A disable comment that no longer hides a report fails, so none outlives its reason.
  options: { typeAware: true, reportUnusedDisableDirectives: 'error' },
  // Generated or copied files that git tracks. Oxlint already skips what `.gitignore` lists, such as `dist` and `coverage`.
  ignorePatterns: ['**/__snapshots__/**', '**/schemas/**', '**/assets/**', '**/public/**'],
  rules: {
    // It reports on idiomatic code more often than on bugs.
    'typescript/no-unsafe-type-assertion': 'off',
    // The loops here wait on purpose: they poll, retry, or run steps in order.
    'no-await-in-loop': 'off',
    // Its other forms read worse, or change an object that the caller still holds.
    'oxc/no-map-spread': 'off',
    // The automatic JSX runtime needs no React import.
    'react/react-in-jsx-scope': 'off',

    // House rules.
    'no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    'no-else-return': 'error',
    curly: ['error', 'multi-line'],
    'default-param-last': 'error',
    'prefer-exponentiation-operator': 'error',
    'promise/prefer-await-to-then': 'error',
    'func-style': ['error', 'declaration', { allowArrowFunctions: true }],
    'react/self-closing-comp': 'error',
    'typescript/array-type': ['error', { default: 'generic' }],
    'typescript/consistent-type-definitions': ['error', 'type'],
    'typescript/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'allow-as-parameter' }],
    'typescript/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
    'typescript/explicit-module-boundary-types': 'error',
    'typescript/no-explicit-any': 'error',
    'typescript/no-inferrable-types': 'error',
    'typescript/prefer-function-type': 'error',
    'unicorn/no-process-exit': 'error',
    'unicorn/prefer-node-protocol': 'error',
    'vitest/max-nested-describe': ['error', { max: 2 }],
    'vitest/valid-title': ['error', { disallowedWords: ['should'] }],

    // Rust-style strictness: what a Rust compiler would reject. Each rule here maps to a Rust guarantee, so the code
    // that passes them ports with fewer surprises.
    // Bindings are immutable unless declared otherwise.
    'prefer-const': 'error',
    'no-var': 'error',
    'no-param-reassign': 'error',
    'no-multi-assign': 'error',
    'typescript/prefer-readonly': 'error',
    'import/no-mutable-exports': 'error',
    // A `match` covers every variant, or says so with a default.
    'typescript/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
    // A `match` arm never runs into the next one.
    'no-fallthrough': 'error',
    // No implicit conversion between types.
    eqeqeq: ['error', 'always', { null: 'ignore' }],
    'no-new-wrappers': 'error',
    'typescript/no-mixed-enums': 'error',
    'typescript/restrict-plus-operands': 'error',
    // An error is always an `Error`, and a caught one is `unknown` until checked.
    'typescript/only-throw-error': 'error',
    'typescript/prefer-promise-reject-errors': 'error',
    'typescript/use-unknown-in-catch-callback-variable': 'error',
    // A future is awaited where it is made, and never passed where nothing awaits it.
    'typescript/no-misused-promises': 'error',
    'typescript/return-await': 'error',
    // An object keeps its shape: no keys from a prototype.
    'guard-for-in': 'error',
    'no-proto': 'error',
    'no-prototype-builtins': 'error',
    // No way around the type checker.
    'no-new-func': 'error',
    'typescript/ban-ts-comment': 'error',
    'typescript/no-unsafe-function-type': 'error',
    'typescript/no-import-type-side-effects': 'error',
    // A value that may be absent is checked, never assumed.
    'typescript/no-non-null-assertion': 'error',

    // Structure.
    'no-restricted-imports': ['error', { patterns: importPatterns }],
    'import/extensions': ['error', 'ignorePackages', { checkTypeImports: true }],
    'import/no-cycle': 'error',
    'import/no-duplicates': 'error',
    // These files only declare globals or register names, and the two packages are loaded for the same reason.
    'import/no-unassigned-import': [
      'error',
      { allow: ['**/global.ts', '**/socket/studio-diagnostics.ts', '**/socket/runner-events.ts', '@nuxt/schema', '@kubb/cli/bin/kubb.js'] },
    ],
    'import/no-default-export': 'error',
    // Every file is kebab-case. A component is the exception, in an override below.
    'unicorn/filename-case': ['error', { case: 'kebabCase' }],
    // A file is named after what it holds and a folder after its domain, never after a role.
    'check-file/filename-blocklist': [
      'error',
      { '**/{types,utils,helpers,constants,shared,common,mocks}.{ts,tsx}': '*' },
      { errorMessage: 'Name a file after what it holds, not after its role.' },
    ],
    'check-file/folder-naming-convention': [
      'error',
      { '**/': 'KEBAB_CASE', '{src,configs,sandbox,docker}/**/': '!(utils|helpers|lib|types|__tests__)' },
      { errorMessage: 'Folders are kebab-case and named after a domain, not after a role.' },
    ],
    'vitest/prefer-importing-vitest-globals': 'error',
    'vitest/consistent-test-filename': ['error', { pattern: String.raw`\.test\.(tsx?|js)$`, allTestPattern: String.raw`\.(test|spec)\.[cm]?[jt]sx?$` }],

    // Size limits. Split a file or function that passes one.
    complexity: ['error', { max: 20 }],
    'max-depth': ['error', { max: 4 }],
    'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
    'max-lines-per-function': ['error', { max: 100, skipBlankLines: true, skipComments: true }],
    'max-params': ['error', { max: 3 }],

    // It reports a registry key type that is `never` until a plugin adds an entry, so it cannot be an error.
    'typescript/no-redundant-type-constituents': 'warn',
  },
  overrides: [
    {
      // Test fixtures build partial or intentionally-invalid mock objects (`{ ... } as GeneratorContext`) that a type
      // annotation or `satisfies` cannot express, so assertions are intentional there. The source rules stay strict.
      files: testFiles,
      rules: {
        'typescript/consistent-type-assertions': 'off',
        'typescript/no-non-null-assertion': 'off',
        'typescript/prefer-promise-reject-errors': 'off',
        'typescript/use-unknown-in-catch-callback-variable': 'off',
        'max-lines': 'off',
        'max-lines-per-function': 'off',
        // Tests name an unused variable `_name`, extend a registry with an `interface`, keep a small helper next to its only
        // use, let `vi.fn()` infer, and pass a method to `expect`.
        'no-underscore-dangle': 'off',
        'typescript/consistent-type-definitions': 'off',
        'typescript/unbound-method': 'off',
        'unicorn/consistent-function-scoping': 'off',
        'vitest/require-mock-type-parameters': 'off',
      },
    },
    ...layers.flat().flatMap((name) => restrictImports([`${directoryOf(name)}/**`], packagePatterns(name))),
    // `internal/` holds the code that the CLI, Kubb Studio, and the bundler plugin share. It uses the engine, never the other way around.
    ...restrictImports(
      ['packages/core/src/**'],
      [
        ...packagePatterns('@kubb/core'),
        {
          regex: String.raw`^\.\.?/(.+/)?internal/`,
          message: 'The engine in @kubb/core must not import from internal/, which holds the code of the CLI, Kubb Studio, and the bundler plugin.',
        },
      ],
      ['packages/core/src/internal/**'],
    ),
    // Every `kubb` command loads `internal/terminal`. A value from `index.ts` would load the whole engine and the TypeScript parser with it.
    ...restrictImports(
      ['packages/core/src/internal/**'],
      [
        ...packagePatterns('@kubb/core'),
        {
          regex: String.raw`^(\.\./)+index\.ts$`,
          allowTypeImports: true,
          message: 'Import the value from the file that declares it. index.ts loads the whole engine, which slows down every kubb command.',
        },
      ],
      testFiles,
    ),
    // KUB-287: the steps that read a parsed document work on plain data, so a port can replace
    // the loader (upgrade and validate) alone.
    ...restrictImports(
      ['packages/adapter-oas/src/schema/**', 'packages/adapter-oas/src/content/**', 'packages/adapter-oas/src/operation/**'],
      [
        ...packagePatterns('@kubb/adapter-oas'),
        {
          group: ['**/document/upgrade-document.ts', '**/document/validate-document.ts', '**/document/validate-spec.ts', '**/document/validate-worker.ts'],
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
    {
      // It reports on correct code: `then` is a JSON Schema keyword here.
      files: ['{packages,internals}/*/src/**', 'docker/runner/server/**'],
      rules: { 'unicorn/no-thenable': 'off' },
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
      files: ['**/*.config.{ts,js}', 'packages/{kubb,unplugin-kubb}/src/*.ts'],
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
  ],
})
