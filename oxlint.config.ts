import { defineConfig } from 'oxlint'

export default defineConfig({
  plugins: ['typescript', 'react'],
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
    'no-unused-vars': ['warn', { varsIgnorePattern: '^_', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    'typescript/no-this-alias': 'off',
    'no-else-return': 'error',
    'default-param-last': 'error',
    'prefer-exponentiation-operator': 'error',
    'typescript/array-type': ['error', { default: 'generic' }],
    'typescript/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'allow-as-parameter' }],
    'typescript/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
    'typescript/no-explicit-any': 'error',
    'typescript/no-inferrable-types': 'error',
    'typescript/prefer-function-type': 'error',
    'react/self-closing-comp': 'error',
    'react/no-array-index-key': 'warn',
  },
  overrides: [
    {
      // Test fixtures build partial or intentionally-invalid mock objects (`{ ... } as GeneratorContext`,
      // `undefined as any`) that a type annotation or `satisfies` cannot express, so assertions and
      // `any` are intentional there. The source rules stay strict.
      files: ['**/*.test.ts', '**/*.test.tsx'],
      rules: {
        'typescript/consistent-type-assertions': 'off',
        'typescript/no-explicit-any': 'off',
      },
    },
    {
      // KUB-287: the steps that read a parsed document work on plain data, so a port can replace
      // the loader (upgrade and validate) alone.
      files: ['packages/adapter-oas/src/schema/**', 'packages/adapter-oas/src/content/**', 'packages/adapter-oas/src/operation/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['**/document/upgrade-document.ts', '**/document/validate.ts', '**/document/validate-spec.ts', '**/document/validate-worker.ts'],
                message: 'schema/, content/ and operation/ must not import the document loader (upgrade and validate).',
              },
            ],
          },
        ],
      },
    },
    {
      // Folder direction in adapter-oas: document < schema < content < operation < macros < adapter.
      files: ['packages/adapter-oas/src/document/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['**/schema/**', '**/content/**', '**/operation/**', '**/macros/**'],
                message: 'document/ must not import from schema/, content/, operation/ or macros/.',
              },
            ],
          },
        ],
      },
    },
    {
      // `unicorn` also turns on its default rules. These two report on correct code: `then` is a JSON Schema
      // keyword here, and a spread copies keys before a loop deletes them or splits a string into code points.
      files: ['{packages,internals}/*/src/**', 'docker/runner/server/**'],
      plugins: ['unicorn'],
      rules: {
        'unicorn/filename-case': ['error', { case: 'kebabCase' }],
        'unicorn/no-thenable': 'off',
        'unicorn/no-useless-spread': 'off',
      },
    },
    {
      // A component file and its test have the name of the component.
      files: ['{packages,internals}/*/src/**/components/**/*.tsx'],
      plugins: ['unicorn'],
      rules: {
        'unicorn/filename-case': ['error', { case: 'pascalCase' }],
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
