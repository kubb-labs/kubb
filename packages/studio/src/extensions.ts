import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { readInstalledPackages } from '@kubb/core'
import { BUNDLED_PACKAGES, readImports } from '@internals/shared'
import {
  AgentMessage,
  AgentPermission,
  type AgentPermissions,
  type InstallExtensionInput,
  type InstallExtensionResult,
  type InstalledExtensions,
  type RemoveExtensionInput,
  type RemoveExtensionResult,
  type UpdateExtensionsInput,
  type UpdateExtensionsResult,
} from './protocol.ts'

/** `owner/slug` or `slug`, as `kubb add` takes it. Checked before it becomes an argument. */
const REGISTRY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/

/** What the extension commands read from the agent. */
export type ExtensionCommandContext = {
  root: string
  configFile: string
  kubbBin?: string
  permissions: AgentPermissions
  /**
   * Why a command that touches the project cannot start right now, as an {@link AgentMessage}.
   */
  busy: () => AgentMessage | undefined
  warn: (warning: { message: string; permission?: AgentPermission }) => Promise<void>
  logCommand: (command: 'installExtension' | 'updateExtensions' | 'removeExtension', info: string, requestedBy?: string, failed?: boolean) => Promise<void>
  runKubb: (input: { bin: string; args: Array<string> }) => Promise<{ failed: boolean; output: string }>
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

// Not cached: the user can install a plugin while the agent runs. Keeps each project
// dependency, config import and built-in that resolves and ships a valid `kubb-extension.json`.
export async function readInstalledExtensions({ root, source }: { root: string; source: Promise<string> }): Promise<InstalledExtensions> {
  // A config that cannot be read or parsed contributes no imports; the built-ins are still listed.
  const imports = await source.then(
    (text) => {
      const result = readImports(text)
      return 'imports' in result ? result.imports : []
    },
    () => [],
  )
  const installed = await readInstalledPackages({ root, packages: [...imports, ...BUNDLED_PACKAGES], resolveFrom: ['kubb'] })

  return new Map(
    installed.flatMap(({ package: name, version, manifest }) =>
      version !== undefined && manifest
        ? [[name, { package: name, version, manifest, ...(BUNDLED_PACKAGES.includes(name) ? { bundled: true as const } : {}) }] as const]
        : [],
    ),
  )
}

type Refusal = { reason: AgentMessage; permission?: AgentPermission }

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
  grants: Array<[granted: boolean, reason: AgentMessage, permission: AgentPermission]>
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
  grants: Array<[granted: boolean, reason: AgentMessage, permission: AgentPermission]>
  busy: AgentMessage | undefined
  kubbBin: string | undefined
}): Refusal | { bin: string } {
  if (!validIds) return { reason: AgentMessage.REGISTRY_ID_INVALID }
  const missing = grants.find(([granted]) => !granted)
  if (missing) return { reason: missing[1], permission: missing[2] }
  if (busy) return { reason: busy }
  return kubbBin ? { bin: kubbBin } : { reason: AgentMessage.KUBB_NOT_INSTALLED }
}

const isRegistryId = (id: unknown): id is string => typeof id === 'string' && REGISTRY_ID.test(id)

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
      [permissions.allowInstall, AgentMessage.INSTALL_NOT_ALLOWED, AgentPermission.INSTALL],
      [permissions.allowConfigEdit, AgentMessage.CONFIG_EDIT_NOT_ALLOWED, AgentPermission.CONFIG_EDIT],
    ],
    context,
  })
  if ('refusal' in checked) return { installed: false, ...checked.refusal }

  const { failed, output } = await context.runKubb({ bin: checked.bin, args: ['add', input.id, '--yes', '--config', context.configFile] })
  await context.logCommand('installExtension', `${failed ? 'failed to install' : 'installed'} ${input.id}`, input.requestedBy, failed)
  return failed ? { installed: false, reason: output } : { installed: true }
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
    grants: [[context.permissions.allowUpdate, AgentMessage.UPDATE_NOT_ALLOWED, AgentPermission.UPDATE]],
    context,
  })
  if ('refusal' in checked) return { updated: false, ...checked.refusal }

  const { failed, output } = await context.runKubb({ bin: checked.bin, args: ['update', ...ids, '--yes'] })
  await context.logCommand('updateExtensions', `${failed ? 'failed to update' : 'updated'} ${ids.join(', ') || 'all extensions'}`, input?.requestedBy, failed)
  return failed ? { updated: false, reason: output } : { updated: true }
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
      [permissions.allowRemove, AgentMessage.REMOVE_NOT_ALLOWED, AgentPermission.REMOVE],
      [permissions.allowConfigEdit, AgentMessage.CONFIG_EDIT_NOT_ALLOWED, AgentPermission.CONFIG_EDIT],
    ],
    context,
  })
  if ('refusal' in checked) return { removed: false, ...checked.refusal }

  const { failed, output } = await context.runKubb({ bin: checked.bin, args: ['remove', input.id, '--yes', '--config', context.configFile] })
  await context.logCommand('removeExtension', `${failed ? 'failed to remove' : 'removed'} ${input.id}`, input.requestedBy, failed)
  return failed ? { removed: false, reason: output } : { removed: true }
}
