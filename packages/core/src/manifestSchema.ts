import { isRecord } from '@internals/utils'
import { isValid } from 'verkit'
import * as z from 'zod/mini'
import type { ExtensionKind } from './extension.ts'
import type { ExtensionManifest, ExtensionManifestOption, JSONValue } from './manifest.ts'

// Lists every field of `T`, so a field added to a manifest type without a rule fails the type check.
type ShapeOf<T> = { [TKey in keyof T]-?: z.ZodMiniType<T[TKey]> }

/** Option path segments that would reach an object's prototype when Studio writes the value by path. */
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype']

const kind = z.enum(['plugin', 'adapter'] satisfies Array<ExtensionKind>)
const filledString = z.string().check(z.minLength(1))

export const packageNameSchema = z.string().check(z.maxLength(214), z.regex(/^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/))

// Registered instead of added with `z.meta`, since `check` would copy the `id` to every schema built on these.
const httpsUrl = z
  .string()
  .check(z.regex(/^https:\/\//), z.url())
  .register(z.globalRegistry, { id: 'httpsUrl' })

const capabilityName = z
  .string()
  .check(z.maxLength(64), z.regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/))
  .register(z.globalRegistry, { id: 'capabilityName' })

const jsonValue = z.custom<JSONValue>((value) => value !== undefined).register(z.globalRegistry, { id: 'jsonValue', description: 'Any JSON value.' })

// Range characters and spaces, with no line break or tab, and no space or `|` at either end. It cannot form a URL or a
// `file:`, `npm:`, `workspace:`, or `github:` spec, so an entry cannot make a package manager install anything else. A
// prerelease can end in `-`, as in `4.0.0-beta-`. verkit judges the range itself in `manifestProblems`.
const semverRange = z.string().check(z.maxLength(256), z.regex(/^[0-9xX*<>=~^v](?:[0-9A-Za-z.+*<>=~^| -]*[0-9A-Za-z*-])?$/))

const maintainer = z.strictObject({
  name: filledString.check(z.describe("Display name, e.g. 'Stijn Van Hulle'.")),
  github: z.optional(filledString).check(z.describe("GitHub username, e.g. 'stijnvanhulle'.")),
})

// `z.meta` adds the rules a refinement checks to the JSON Schema, since zod leaves a refinement out of it.
const capability = z.strictObject({
  name: capabilityName.check(z.describe("The capability's name, e.g. 'types'.")),
  when: z.optional(
    z.record(z.string(), jsonValue).check(
      z.refine((value) => Object.keys(value).length > 0),
      z.meta({
        minProperties: 1,
        description:
          'The option values the capability depends on, by option key, e.g. { "inferred": true }. Every entry must hold, and an unset option counts as its default. Left out, the extension always provides the capability.',
      }),
    ),
  ),
})

// Loose, so a field that a later Kubb adds does not make this version skip the manifest. `z.meta` lets editors flag a typo.
const choice = z.looseObject({ label: z.optional(z.string()), value: jsonValue }).check(z.meta({ additionalProperties: false }))

const option = z
  .looseObject({
    key: filledString.check(z.describe("Stable UI key, unique within the manifest, e.g. 'enumType'.")),
    path: z
      .array(
        filledString.check(
          z.refine((segment) => !UNSAFE_KEYS.includes(segment)),
          z.meta({ not: { enum: UNSAFE_KEYS } }),
        ),
      )
      .check(z.minLength(1), z.describe("Where the value lives in the options object, e.g. ['enum', 'type'].")),
    label: filledString.check(z.describe("Field label, e.g. 'Enum Type'.")),
    description: z.optional(z.string()).check(z.describe('Help text shown under the field.')),
    type: z.enum(['select', 'boolean', 'text', 'number', 'list']).check(z.describe('Field type.')),
    default: z.optional(jsonValue).check(z.describe("The plugin's runtime default, shown when unset. A value equal to it is not written.")),
    placeholder: z
      .optional(z.string())
      .check(z.describe("Text, number, and list only. Example shown while the field is empty, e.g. 'https://api.example.com'. Defaults to the label.")),
    multiline: z.optional(z.boolean()).check(z.describe('Text only. The value can span several lines, e.g. a file banner.')),
    choices: z.optional(z.array(choice)).check(z.describe("Select only. A choice with value null means 'leave unset'.")),
    trueValue: z.optional(jsonValue).check(z.describe('Boolean only. Value written for true. Defaults to true.')),
    falseValue: z.optional(jsonValue).check(z.describe('Boolean only. Value written for false. Defaults to false.')),
    item: z
      .optional(jsonValue)
      .check(z.describe("List only. Template for each entry, where every string '$item' is replaced by the entry. Without it, entries are plain strings.")),
    itemCase: z.optional(z.enum(['upper'])).check(z.describe('List only. Upper-case each entry before writing.')),
  } satisfies ShapeOf<ExtensionManifestOption>)
  .check(
    // `manifestProblems` checks this one, so it can name the option.
    z.meta({
      id: 'option',
      additionalProperties: false,
      allOf: [
        {
          if: { properties: { type: { const: 'select' } } },
          then: { required: ['choices'], properties: { choices: { type: 'array', minItems: 1 } } },
        },
      ],
    }),
  )

const runtimeDependencies = z.pipe(
  // `z.record` skips a `__proto__` key without checking it.
  z.custom<Record<string, unknown>>((value) => isRecord(value) && !Object.hasOwn(value, '__proto__')),
  z.record(
    packageNameSchema,
    semverRange.check(z.describe("A semver range, e.g. '^4.0.0'. Tags, URLs, and file:, npm:, workspace:, or github: specs are not allowed.")),
  ),
)

/**
 * Every rule for the shape of a `kubb-extension.json`. `schemas/kubb-extension.json` is generated from it: run
 * `pnpm test manifest -u` after a change here.
 */
export const manifestSchema = z
  .looseObject({
    $schema: z.optional(z.string()).check(z.describe('Reference to this schema for editor validation.')),
    kind: kind.check(z.describe('Extension kind.')),
    // A refinement, so the JSON Schema accepts the names it did before.
    name: filledString.check(
      z.refine((name) => packageNameSchema.safeParse(name).success),
      z.describe("The extension's meta.name, e.g. 'plugin-zod'."),
    ),
    export: z.string().check(z.regex(/^[A-Za-z_$][A-Za-z0-9_$]*$/), z.describe("The factory export users call in kubb.config.ts, e.g. 'pluginZod'.")),
    displayName: filledString.check(z.describe("Human-readable name, e.g. 'Zod'.")),
    description: filledString.check(z.describe('One sentence on what the extension does.')),
    category: z.optional(z.string()).check(z.describe("Category for organization and filtering, e.g. 'validation'.")),
    icon: z
      .optional(
        z.strictObject({
          light: httpsUrl.check(z.describe('Icon for light mode.')),
          dark: z.optional(httpsUrl).check(z.describe('Icon for dark mode. Falls back to light when omitted.')),
        }),
      )
      .check(z.describe('Icon URLs per color scheme.')),
    media: z.optional(z.array(httpsUrl)).check(z.meta({ deprecated: true, description: 'Screenshots or videos, as HTTPS URLs. Kubb v6 ignores this field.' })),
    tags: z.optional(z.array(z.string())).check(z.describe('Search keywords.')),
    docs: z.optional(httpsUrl).check(z.describe('Documentation URL.')),
    maintainers: z.optional(z.array(maintainer)).check(z.describe('People who maintain the extension, shown on its kubb.dev page.')),
    dependencies: z.optional(z.array(packageNameSchema)).check(z.describe("Names of the extensions that must be in the same config, e.g. ['plugin-ts'].")),
    optionalDependencies: z
      .optional(z.array(packageNameSchema))
      .check(
        z.describe(
          "Names of the extensions used when they are in the same config, or needed only for some option values, e.g. ['plugin-faker'] for plugin-msw's parser: 'faker'.",
        ),
      ),
    provides: z.optional(z.array(capability)).check(
      z.meta({
        deprecated: true,
        description:
          'What the extension gives the other extensions in the config, e.g. [{ "name": "types" }] for plugin-ts. Entries with the same name are alternatives: the extension provides the capability when the `when` of any one holds. Kubb v6 ignores this field.',
      }),
    ),
    requires: z.optional(z.array(capabilityName)).check(
      z.meta({
        deprecated: true,
        description:
          "Names of the capabilities the extension needs from any other extension in the config, e.g. ['types']. Kubb v6 ignores this field. Use dependencies for an extension that must be in the config, and optionalDependencies when any one of several is enough.",
      }),
    ),
    runtimeDependencies: z
      .optional(runtimeDependencies)
      .check(
        z.describe(
          'npm packages the generated code imports at runtime, with the semver range it supports, e.g. { "zod": "^4.0.0" }. kubb add, kubb init, and kubb update install the ones the project lacks as regular dependencies.',
        ),
      ),
    compatibility: z
      .optional(
        z.strictObject({
          kubb: z.optional(z.string()).check(z.describe("Supported Kubb version range, e.g. '>=5.8.0'.")),
          node: z.optional(z.string()).check(z.describe("Supported Node.js version range, e.g. '>=22'.")),
        }),
      )
      .check(z.describe('Version ranges the extension supports. Only these two keys are allowed, so a typo cannot skip a check.')),
    role: z
      .optional(z.enum(['client', 'consumer']))
      .check(z.describe("Plugins only. 'client' provides the HTTP client runtime, 'consumer' calls one but ships none.")),
    beta: z
      .optional(z.boolean())
      .check(
        z.describe(
          'The extension is in beta: it works, but its options and output can still change in a minor release. kubb.dev and Kubb Studio show a Beta badge.',
        ),
      ),
    options: z
      .optional(z.array(option))
      .check(z.describe('Form fields Kubb Studio renders. Each field edits the value at `path` inside the options object passed to the factory.')),
  } satisfies ShapeOf<ExtensionManifest>)
  .check(
    z.meta({
      $id: 'https://kubb.dev/schemas/kubb-extension.json',
      title: 'Kubb Extension Manifest',
      description:
        'The kubb-extension.json file at the root of a Kubb plugin or adapter package. It ships with the package on npm or GitHub, and the Kubb extension registry, the Kubb CLI, and Kubb Studio read it. Readers ignore unknown top-level keys.',
    }),
  )

const version = z.string().check(z.refine((value) => isValid(value)))

// No field can reach a package manager as a flag or path, and a GitHub tag names the version.
const artifact = z.discriminatedUnion('kind', [
  z.looseObject({ kind: z.literal('npm'), package: packageNameSchema, version }),
  z
    .looseObject({
      kind: z.literal('github'),
      package: packageNameSchema,
      version,
      owner: z.string().check(z.regex(/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/)),
      repo: z.string().check(z.regex(/^(?!\.\.?$)[A-Za-z0-9._-]{1,100}$/)),
      tag: z.string(),
      commit: z.string().check(z.regex(/^[0-9a-f]{40}$/)),
    })
    .check(z.refine((value) => value.tag === value.version || value.tag === `v${value.version}`)),
])

/**
 * A registry entry without its `manifest`, which `isExtensionManifest` checks.
 */
export const registryEntrySchema = z.looseObject({
  id: z.string().check(z.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  kind,
  type: z.enum(['official', 'community']),
  artifact,
})
