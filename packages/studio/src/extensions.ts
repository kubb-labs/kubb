import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { readInstalledPackages } from '@kubb/core'
import { BUNDLED_PACKAGES, readImports, RUNTIME_LIBRARIES_MISSING } from '@internals/shared'
import {
  RunnerMessage,
  RunnerPermission,
  type RunnerPermissions,
  type InstallExtensionInput,
  type InstallExtensionResult,
  type InstalledExtensions,
  type RemoveExtensionInput,
  type RemoveExtensionResult,
  type UpdateExtensionsInput,
  type UpdateExtensionsResult,
} from './protocol.ts'
import type { RunToolResult } from './runTool.ts'

/** `owner/slug` or `slug`, as `kubb add` takes it. Checked before it becomes an argument. */
const REGISTRY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/

/** What the extension commands read from the runner. */
export type ExtensionCommandContext = {
  root: string
  configFile: string
  kubbBin?: string
  permissions: RunnerPermissions
  /**
   * Why a command that touches the project cannot start right now, as a {@link RunnerMessage}.
   */
  busy: () => RunnerMessage | undefined
  warn: (warning: { message: string; permission?: RunnerPermission }) => Promise<void>
  logCommand: (command: 'installExtension' | 'updateExtensions' | 'removeExtension', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
  runKubb: (input: { bin: string; args: Array<string> }) => Promise<RunToolResult>
}

/** The CLI the project depends on, so `kubb add` installs next to what the config imports. */
function findKubbBin(root: string): string | undefined {
  const requireModule = createRequire(path.resolve(root, 'package.json'))
  const names = ['kubb', '@kubb/cli']
  // Nearest directory first, so a nested project does not pick up an ancestor's CLI.
  return (requireModule.resolve.paths('kubb') ?? [])
    .flatMap((dir) => names.map((name) => path.join(dir, name, 'bin', 'kubb.js')))
    .find((bin) => existsSync(bin))
}

// Not cached: the user can install a plugin while the runner is up. Keeps each project
// dependency, config import and built-in that resolves and ships a valid `kubb-extension.json`.
export async function readInstalledExtensions({ root, source }: { root: string; source: Promise<string> }): Promise<InstalledExtensions> {
  // A config that cannot be read or parsed adds no imports, and the built-ins are still listed.
  const imports = await source.then(
    (text) => {
      const result = readImports(text)
      return 'imports' in result ? result.imports : []
    },
    () => [],
  )
  const [installed, dependencies] = await Promise.all([
    readInstalledPackages({ root, packages: [...imports, ...BUNDLED_PACKAGES], resolveFrom: ['kubb'] }),
    readDependencies(root),
  ])

  return new Map(
    installed.flatMap(({ package: name, version, manifest }) => {
      if (version === undefined || !manifest) return []
      const bundled = BUNDLED_PACKAGES.includes(name)

      return [
        [
          name,
          {
            package: name,
            version,
            manifest,
            ...(bundled && { bundled: true as const }),
            ...(bundled && !isImportable({ root, name, dependencies }) && { importable: false as const }),
          },
        ] as const,
      ]
    }),
  )
}

/**
 * Whether kubb.config.ts at `root` can import `name`: the project lists it, as Yarn PnP needs, or it sits in a
 * `node_modules` folder from `root` up, where an ESM import looks. `NODE_PATH` and global folders do not count, since
 * an ESM import ignores them.
 */
function isImportable({ root, name, dependencies }: { root: string; name: string; dependencies: ReadonlyArray<string> }): boolean {
  if (dependencies.includes(name)) return true

  return ancestors(path.resolve(root)).some((dir) => existsSync(path.join(dir, 'node_modules', name, 'package.json')))
}

function ancestors(dir: string): Array<string> {
  const parent = path.dirname(dir)

  return parent === dir ? [dir] : [dir, ...ancestors(parent)]
}

/** The packages the project's package.json lists in `dependencies` or `devDependencies`. */
async function readDependencies(root: string): Promise<Array<string>> {
  const packageJSON = await readFile(path.join(root, 'package.json'), 'utf8').then(
    (text) => JSON.parse(text) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> },
    () => undefined,
  )

  return [...Object.keys(packageJSON?.dependencies ?? {}), ...Object.keys(packageJSON?.devDependencies ?? {})]
}

type Refusal = { reason: RunnerMessage; permission?: RunnerPermission }

/**
 * Checks, in order, the registry ids, each grant, a running command, and the `kubb` bin. Returns the
 * first refusal, already reported through `context.warn`, or the bin to run.
 */
async function checkCommand({
  label,
  validIds,
  grants,
  context,
}: {
  label: string
  validIds: boolean
  grants: Array<[granted: boolean, reason: RunnerMessage, permission: RunnerPermission]>
  context: ExtensionCommandContext
}): Promise<{ refusal: Refusal } | { bin: string }> {
  const { root, kubbBin = findKubbBin(root) } = context
  const checked = firstRefusal({ validIds, grants, busy: context.busy(), kubbBin })
  if ('bin' in checked) return checked
  await context.warn({ message: `Ignored ${label}: ${checked.reason}`, permission: checked.permission })
  return { refusal: checked }
}

function firstRefusal({
  validIds,
  grants,
  busy,
  kubbBin,
}: {
  validIds: boolean
  grants: Array<[granted: boolean, reason: RunnerMessage, permission: RunnerPermission]>
  busy: RunnerMessage | undefined
  kubbBin: string | undefined
}): Refusal | { bin: string } {
  if (!validIds) return { reason: RunnerMessage.REGISTRY_ID_INVALID }
  const missing = grants.find(([granted]) => !granted)
  if (missing) return { reason: missing[1], permission: missing[2] }
  if (busy) return { reason: busy }
  return kubbBin ? { bin: kubbBin } : { reason: RunnerMessage.KUBB_NOT_INSTALLED }
}

const isRegistryId = (id: unknown): id is string => typeof id === 'string' && REGISTRY_ID.test(id)

// The verdict line of a command summary: a status symbol, then the title.
const VERDICT = /^[✓✗!◇○] /

/**
 * Whether the command's verdict, the last line of `stdout` that starts with a status symbol, says only the runtime
 * libraries failed. A manifest description printed before the verdict never decides it. It reads all of stdout, since
 * the output a caller shows keeps only its last lines, which stderr can fill.
 */
function onlyLibrariesMissing(stdout: string): boolean {
  return (
    stdout
      .split('\n')
      .findLast((line) => VERDICT.test(line))
      ?.trimEnd()
      .endsWith(`; ${RUNTIME_LIBRARIES_MISSING}`) ?? false
  )
}

/**
 * Installs a registry extension into the project with `kubb add <id> --yes`, which also adds a
 * plugin to `kubb.config.ts`. Studio calls `connect()` again afterwards to see the result.
 */
export async function installExtension(input: InstallExtensionInput, context: ExtensionCommandContext): Promise<InstallExtensionResult> {
  const { permissions } = context
  const checked = await checkCommand({
    label: 'install',
    validIds: isRegistryId(input?.id),
    grants: [
      [permissions.allowInstall, RunnerMessage.INSTALL_NOT_ALLOWED, RunnerPermission.INSTALL],
      [permissions.allowConfigEdit, RunnerMessage.CONFIG_EDIT_NOT_ALLOWED, RunnerPermission.CONFIG_EDIT],
    ],
    context,
  })
  if ('refusal' in checked) return { installed: false, ...checked.refusal }

  const { failed, output, stdout } = await context.runKubb({ bin: checked.bin, args: ['add', input.id, '--yes', '--config', context.configFile] })
  // `kubb add` exits with 1 when only the runtime libraries fail, after it installed and configured the extension.
  const librariesMissing = failed && onlyLibrariesMissing(stdout)
  const installed = !failed || librariesMissing
  const info = `${installed ? 'installed' : 'failed to install'} ${input.id}${librariesMissing ? ' without its runtime libraries' : ''}`
  await context.logCommand('installExtension', info, input.requestedBy, failed)
  return { installed, ...(failed && { reason: output }) }
}

/**
 * Moves installed extensions to the registry's version with `kubb update [ids] --yes`, which
 * installs packages and leaves `kubb.config.ts` alone. Studio calls `connect()` again afterwards.
 */
export async function updateExtensions(input: UpdateExtensionsInput, context: ExtensionCommandContext): Promise<UpdateExtensionsResult> {
  const ids = input?.ids ?? []
  const checked = await checkCommand({
    label: 'update',
    validIds: Array.isArray(ids) && ids.every(isRegistryId),
    grants: [[context.permissions.allowUpdate, RunnerMessage.UPDATE_NOT_ALLOWED, RunnerPermission.UPDATE]],
    context,
  })
  if ('refusal' in checked) return { updated: false, ...checked.refusal }

  const { failed, output, stdout } = await context.runKubb({ bin: checked.bin, args: ['update', ...ids, '--yes'] })
  // `kubb update` exits with 1 when only the runtime libraries fail, after it installed the new versions.
  const librariesMissing = failed && onlyLibrariesMissing(stdout)
  const updated = !failed || librariesMissing
  const info = `${updated ? 'updated' : 'failed to update'} ${ids.join(', ') || 'all extensions'}${librariesMissing ? ' without their runtime libraries' : ''}`
  await context.logCommand('updateExtensions', info, input?.requestedBy, failed)
  return { updated, ...(failed && { reason: output }) }
}

/**
 * Removes an extension with `kubb remove <id> --yes`, which deletes it from `kubb.config.ts` and
 * uninstalls its package. Studio calls `connect()` again afterwards.
 */
export async function removeExtension(input: RemoveExtensionInput, context: ExtensionCommandContext): Promise<RemoveExtensionResult> {
  const { permissions } = context
  const checked = await checkCommand({
    label: 'remove',
    validIds: isRegistryId(input?.id),
    grants: [
      [permissions.allowRemove, RunnerMessage.REMOVE_NOT_ALLOWED, RunnerPermission.REMOVE],
      [permissions.allowConfigEdit, RunnerMessage.CONFIG_EDIT_NOT_ALLOWED, RunnerPermission.CONFIG_EDIT],
    ],
    context,
  })
  if ('refusal' in checked) return { removed: false, ...checked.refusal }

  const { failed, output } = await context.runKubb({ bin: checked.bin, args: ['remove', input.id, '--yes', '--config', context.configFile] })
  await context.logCommand('removeExtension', `${failed ? 'failed to remove' : 'removed'} ${input.id}`, input.requestedBy, failed)
  return failed ? { removed: false, reason: output } : { removed: true }
}
