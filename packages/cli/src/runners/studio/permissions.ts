import * as prompts from '@clack/prompts'
import { KUBB_CONFIG_FILENAME } from '@internals/shared'
import { isCIEnvironment } from '@internals/utils'
import { RunnerPermission } from '@kubb/studio/protocol'
import { renamedStudioPermissions } from '../../commands/shared.ts'
import { canUseTTY } from '../../utils/env.ts'
import { type Credentials, getProjectRoot, updateCredentials } from './credentials.ts'
import type { StudioOptions } from './run.ts'

/**
 * What each permission is asked as, in the order the list shows them.
 */
const PERMISSION_PROMPTS: Record<
  RunnerPermission,
  {
    /**
     * Short label for the connect summary.
     */
    label: string
    title: (configPath: string) => string
    hint: string
  }
> = {
  [RunnerPermission.READ]: { label: 'read source', title: () => 'Read generated files', hint: 'show code in the browser' },
  [RunnerPermission.READ_INPUT]: { label: 'read input', title: () => 'Read the parsed input spec', hint: 'browse schemas and operations' },
  [RunnerPermission.WRITE]: { label: 'write files', title: () => 'Write files to disk', hint: 'generate from the browser' },
  [RunnerPermission.CONFIG_EDIT]: { label: 'edit config', title: (configPath) => `Change ${configPath}`, hint: 'edit plugin options' },
  [RunnerPermission.ADD]: { label: 'add plugins', title: () => 'Add extensions from the registry', hint: 'kubb add from the browser' },
  [RunnerPermission.UPDATE]: { label: 'update plugins', title: () => 'Update installed extensions', hint: 'kubb update from the browser' },
  [RunnerPermission.REMOVE]: { label: 'remove plugins', title: () => 'Remove extensions', hint: 'kubb remove from the browser' },
  [RunnerPermission.INPUT_EDIT]: {
    label: 'edit input',
    title: (configPath) => `Save the input spec from Studio and point input in ${configPath} at it`,
    hint: 'keep a pasted spec, URL, or git file',
  },
  [RunnerPermission.EXEC]: { label: 'run tools', title: () => 'Run the formatter, linter, and postGenerate', hint: 'after each generation' },
}

const PERMISSIONS = Object.entries(PERMISSION_PROMPTS).map(([key, prompt]) => ({ key: key as RunnerPermission, ...prompt }))

/** The labels of the granted permissions, for the connect summary. */
export function formatPermissionSummary(granted: Record<RunnerPermission, boolean>): string {
  return (
    PERMISSIONS.filter(({ key }) => granted[key])
      .map(({ label }) => label)
      .join(' · ') || 'no permissions'
  )
}

/**
 * Resolves Studio permissions for the current project.
 * Flags win, saved answers are reused, and the rest are asked in one list. The answers are saved in
 * the project's credential file (see `getProjectRoot`).
 */
export async function resolvePermissions(
  options: StudioOptions,
  credentials: Credentials,
  configPath: string = KUBB_CONFIG_FILENAME,
  { edit = false }: { edit?: boolean } = {},
): Promise<Record<RunnerPermission, boolean>> {
  const project = getProjectRoot()
  const remembered = withRenamedPermissions(credentials.projects?.[project])
  const granted = Object.fromEntries(PERMISSIONS.map(({ key }) => [key, options.permission[key] || remembered?.[key] === true])) as Record<
    RunnerPermission,
    boolean
  >
  // `edit` asks again for every permission no flag grants, with the saved ones checked.
  const pending = PERMISSIONS.filter(({ key }) => !options.permission[key] && (edit || typeof remembered?.[key] !== 'boolean'))

  if (!pending.length || isCIEnvironment() || !canUseTTY()) return granted

  prompts.updateSettings({ withGuide: true })
  const selected = await prompts.multiselect({
    message: 'What may Kubb Studio do in this project?',
    options: pending.map(({ key, title, hint }) => ({ value: key, label: title(configPath), hint })),
    ...(edit ? { initialValues: pending.filter(({ key }) => remembered?.[key] === true).map(({ key }) => key) } : {}),
    required: false,
  })
  // A canceled list grants nothing and saves nothing, so the next run asks again.
  if (prompts.isCancel(selected)) {
    if (edit) throw new Error('Canceled. Permissions are unchanged.')
    return granted
  }

  const answers = Object.fromEntries(pending.map(({ key }) => [key, selected.includes(key)]))
  // Merged into the stored record, so a token refreshed by a running connection is kept.
  await updateCredentials((stored) => {
    const current = stored ?? credentials
    return { ...current, projects: { ...current.projects, [project]: { ...withRenamedPermissions(current.projects?.[project]), ...answers } } }
  })

  return { ...granted, ...answers }
}

/** Moves answers saved under an old permission name, such as `allowInstall`, to the current name. */
function withRenamedPermissions(saved: Partial<Record<string, boolean>> | undefined): Partial<Record<RunnerPermission, boolean>> | undefined {
  if (!saved) return saved
  const current: Partial<Record<string, boolean>> = { ...saved }
  for (const [old, name] of Object.entries(renamedStudioPermissions)) {
    if (!(old in current)) continue
    current[name] ??= current[old]
    delete current[old]
  }
  return current as Partial<Record<RunnerPermission, boolean>>
}
