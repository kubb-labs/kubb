import { pluginId as dryRunId } from '@gunshi/plugin-dryrun'
import type { DryRunExtension } from '@gunshi/plugin-dryrun'
import type { RunnerPermission } from '@kubb/studio/protocol'

export { dryRunId }

/** Extension shape gunshi's command context carries with `@gunshi/plugin-dryrun`; the `extensions` type parameter of `defineWithTypes`. */
export type DryRunExtensions = {
  [dryRunId]: DryRunExtension
}

export const configArg = {
  config: {
    type: 'string',
    description: 'Path to the Kubb config',
    short: 'c',
  },
} as const

export const yesArg = {
  yes: {
    type: 'boolean',
    description: 'Skip the confirmation',
    short: 'y',
    default: false,
  },
} as const

export const logLevelArg = {
  logLevel: {
    type: 'enum',
    choices: ['silent', 'info', 'verbose'] as const,
    description: 'Info, silent or verbose',
    short: 'l',
    default: 'info',
    toKebab: true,
  },
} as const

export const studioConnectionArgs = {
  url: {
    type: 'string',
    description: 'Base URL of the Kubb Studio instance. Defaults to the one this project paired with, else https://kubb.studio',
  },
} as const

/** The description of each `--allow-*` flag, keyed by the runner permission it grants. */
const studioPermissionFlags = {
  allowRead: 'Read the source of files a generation produced. Asked for once per project when omitted',
  allowReadInput: 'Read the parsed input spec (the Kubb AST). Asked for once per project when omitted',
  allowWrite: 'Write generated files to disk. Asked for once per project when omitted',
  allowConfigEdit: 'Let Studio change plugin options in kubb.config.ts. Asked for once per project when omitted',
  allowAdd: 'Let Studio add extensions from the registry with kubb add, which also edits kubb.config.ts. Asked for once per project when omitted',
  allowUpdate: 'Let Studio update installed extensions with kubb update. Asked for once per project when omitted',
  allowRemove: 'Let Studio remove extensions with kubb remove, which edits kubb.config.ts and uninstalls packages. Asked for once per project when omitted',
  allowInputEdit:
    'Let Studio save the input spec it sends, from kubb studio push or the Studio editor, and point input in kubb.config.ts at it. Asked for once per project when omitted',
  allowExec: 'Run the formatter, the linter, and output.postGenerate after a generation',
} as const satisfies Record<RunnerPermission, string>

export type BooleanFlag = { type: 'boolean'; description: string; default: false; toKebab: true }

/**
 * One `--allow-*` boolean flag per {@link RunnerPermission}, off by default.
 */
export const studioPermissionArgs = Object.fromEntries(
  Object.entries(studioPermissionFlags).map(([key, description]) => [key, { type: 'boolean', description, default: false, toKebab: true }]),
) as Record<RunnerPermission, BooleanFlag>

/** The flag for a runner permission or other camelCase key, such as `allowReadInput` → `--allow-read-input`. */
export function toFlag(key: string): string {
  return `--${key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`
}

/**
 * Maps the parsed `--allow-*` flags onto the runner permissions.
 */
export function toRunnerPermissions(values: Partial<Record<string, unknown>>): Record<RunnerPermission, boolean> {
  return Object.fromEntries(Object.keys(studioPermissionFlags).map((permission) => [permission, values[permission] === true])) as Record<
    RunnerPermission,
    boolean
  >
}
