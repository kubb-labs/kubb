import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { BUNDLED_PACKAGES, ConfigEditOperation, extensionKinds, editConfig, editConfigFile, findConfigFile, readConfig, readImports } from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, type InstalledPackage, readInstalledPackages, type RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import { closestIds, extensionLabel, fetchRegistryIndex, registryUrl, summarize, toRegistryId, toShortId } from '../../utils/registry.ts'
import { exitCodeOf } from '../../utils/exitCode.ts'
import { detectPackageManager, uninstallPackages } from '../init/utils.ts'

export type RemoveOptions = {
  /**
   * Registry ids, each `owner/slug` or a bare `slug` for an official extension. Picked from the installed ones when empty.
   */
  ids: Array<string>
  configPath?: string
  yes: boolean
  uninstall: boolean
  dryRun?: boolean
}

type Project = {
  installed: Array<InstalledPackage>
  source: string
}

type RemoveExtensionOptions = Project & {
  id: string
  /**
   * The id as it was typed, for the message when the registry does not list it.
   */
  input: string
  entries: Array<RegistryEntry>
  configFile: string
  configName: string
  cwd: string
  yes: boolean
  uninstall: boolean
  dryRun: boolean
  summary: ReturnType<typeof createSummary>
}

/** The lines of `before` that `after` no longer has, trimmed. */
function removedLines({ before, after }: { before: string; after: string }): Array<string> {
  const remaining = after.split('\n')
  return before
    .split('\n')
    .filter((line) => {
      const index = remaining.indexOf(line)
      if (index !== -1) remaining.splice(index, 1)
      return index === -1 && line.trim() !== ''
    })
    .map((line) => line.trim())
}

/** The installed packages and the config source. */
async function readProject({ cwd, configFile }: { cwd: string; configFile: string }): Promise<Project> {
  const [installed, source] = await Promise.all([readInstalledPackages({ root: cwd }), read(configFile)])

  return { installed, source }
}

/**
 * The installed extensions the registry lists, less the ones that ship with `kubb`, sorted by short id.
 */
function removableEntries({ entries, installed }: { entries: Array<RegistryEntry>; installed: Array<InstalledPackage> }): Array<RegistryEntry> {
  const packages = new Set(installed.map((item) => item.package))

  return entries
    .filter((entry) => packages.has(entry.artifact.package) && !BUNDLED_PACKAGES.includes(entry.artifact.package))
    .toSorted((a, b) => toShortId(a.id).localeCompare(toShortId(b.id)))
}

/** The ids picked from `entries`. Empty when nothing is picked or the prompt is canceled. */
async function selectExtensions(entries: Array<RegistryEntry>): Promise<Array<string>> {
  const ids = await clack.autocompleteMultiselect({
    message: 'Pick the extensions to remove',
    placeholder: 'Search',
    options: entries.map((entry) => ({ value: entry.id, label: extensionLabel({ id: entry.id, text: summarize(entry.manifest.description) }) })),
    required: false,
  })

  return clack.isCancel(ids) ? [] : ids
}

/**
 * Removes one extension: its checks, preview, confirmation, config edit, uninstall, and its own
 * summary. A failure sets the exit code and ends only this id.
 */
async function removeExtension({
  id,
  input,
  entries,
  installed,
  source,
  configFile,
  configName,
  cwd,
  yes,
  uninstall,
  dryRun,
  summary,
}: RemoveExtensionOptions): Promise<void> {
  const fail = (title: string, lines: ReadonlyArray<string>) => {
    summary(title, 'failed', lines)
    process.exitCode = 1
  }

  try {
    const versions = new Map(installed.map((item) => [item.package, item.version]))

    const entry = entries.find((candidate) => candidate.id === id)
    if (!entry) {
      const suggestions = closestIds({ input: id, ids: entries.map((candidate) => candidate.id) }).map(toShortId)
      return fail(
        `No extension named ${input}`,
        suggestions.map((suggestion) => `  kubb remove ${suggestion}`),
      )
    }
    const { artifact, manifest } = entry
    const kind = pascalCase(manifest.kind)
    if (manifest.kind === extensionKinds.adapter)
      return fail('The adapter cannot be removed', [`  A config needs one adapter. Change it in ${configName} by hand.`])

    // Only calls that run count: a plugin Studio switched off is a comment, as in Studio's own check.
    const view = readConfig(source)
    const running = new Set(
      view.managed
        ? view.configs.flatMap((config) => [...config.plugins, ...(config.parsers ?? [])].filter((call) => !call.disabled).map((call) => call.packageName))
        : [],
    )
    const dependents = entries.filter(
      (other) => other.id !== entry.id && other.manifest.dependencies?.includes(manifest.name) && running.has(other.artifact.package),
    )
    if (dependents.length) {
      const names = dependents.map((other) => other.manifest.name).join(', ')
      return fail(`${names} ${dependents.length === 1 ? 'needs' : 'need'} ${manifest.name}`, [`  Remove ${names} first.`])
    }

    const edits = [
      {
        operation: ConfigEditOperation.REMOVE_EXTENSION,
        ...(manifest.kind === extensionKinds.parser ? { kind: extensionKinds.parser } : {}),
        plugin: artifact.package,
      },
    ]
    const preview = editConfig({ source, edits })
    const outcome = preview.outcomes[0]
    if (!outcome?.applied) return fail(`Could not edit ${configName}`, [`  ${outcome?.reason ?? 'the config file was not changed'}`])

    // Bundled extensions leave the config but stay installed.
    const bundled = BUNDLED_PACKAGES.includes(artifact.package)
    // Another `defineConfig` entry can still import it, and uninstalling it then breaks the config.
    // An edited config that cannot be read back counts as still importing it, so nothing is uninstalled on a guess.
    const imports = readImports(preview.source)
    const stillImported = !('imports' in imports) || imports.imports.includes(artifact.package)
    const uninstalls = uninstall && !bundled && !stillImported && versions.has(artifact.package)
    if (!preview.changed && !uninstalls) {
      summary(`${manifest.name} is not in the project`, 'success', ['  No changes made'])
      return
    }

    const packageLine = (() => {
      if (uninstalls) return `Uninstalls ${artifact.package}`
      if (bundled) return `Keeps     ${artifact.package}, which ships with kubb`
      if (stillImported) return `Keeps     ${artifact.package}, which another config entry still imports`
      return 'Uninstalls nothing'
    })()
    logStep(`${kind} ${styleText('cyan', manifest.name)} v${versions.get(artifact.package) ?? artifact.version}`)
    logBlock([
      `Config    ${configName}`,
      ...removedLines({ before: source, after: preview.source }).map((line) => styleText('red', `  - ${line}`)),
      packageLine,
    ])

    if (dryRun) {
      summary(`${kind} not removed`, 'planned', ['Dry run: nothing was uninstalled or written. Run the same command without --dry-run to remove it.'])
      return
    }

    const confirmed = yes || (await clack.confirm({ message: 'Remove it?', initialValue: true }))
    if (clack.isCancel(confirmed) || !confirmed) {
      summary('Remove canceled', 'canceled', [`  ${kind}  ${manifest.name}`, '  No changes made'])
      return
    }

    if (preview.changed) {
      const written = await editConfigFile({ filePath: configFile, edits })
      if (!written.outcomes[0]?.applied) return fail(`Could not edit ${configName}`, [`  ${written.outcomes[0]?.reason ?? 'the config file was not changed'}`])
      logStep(`${manifest.export}() removed from ${configName}`)
    }
    const packageManager = await detectPackageManager(cwd)
    if (uninstalls)
      await withSpinner({
        message: `Uninstalling ${artifact.package} with ${packageManager.name}`,
        promise: uninstallPackages({ packages: [artifact.package], packageManager, cwd }),
      })

    summary(`${kind} removed`, 'success', [
      `  Packages  ${uninstalls ? `${artifact.package} uninstalled with ${packageManager.name}` : 'none uninstalled'}`,
      '',
      'Next     kubb generate',
    ])
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}

/**
 * Removes plugins or parsers from `kubb.config.ts` and uninstalls their packages. Without ids, asks
 * which of the installed ones to remove. Runs the ids one after the other, each with its own preview,
 * confirmation, and summary, and keeps a failed id's exit code. Refuses the adapter, which the config
 * needs, and an extension another one in the config depends on. With `dryRun`, stops after each
 * preview: uninstalls nothing and leaves the config as it is.
 */
export async function run({ ids, configPath, yes, uninstall, dryRun = false }: RemoveOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Remove ')) })

  try {
    if (!ids.length && yes)
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: 'Pass registry ids, such as plugin-zod, when using --yes.',
        help: 'Run `kubb remove plugin-zod --yes`, or drop `--yes` to pick from a list.',
      })
    // Every id is checked before the first one is removed, and an id named twice runs once.
    const named = new Map(ids.map((input) => [toRegistryId(input), input]))
    const configFile = configPath ? path.resolve(configPath) : findConfigFile(cwd)
    if (!configFile)
      throw new Diagnostics.Error({
        code: Diagnostics.code.configNotFound,
        severity: 'error',
        message: 'No kubb.config.ts found. Pass its path with --config.',
        help: 'Run `kubb remove <id> --config <path>`.',
      })
    const configName = path.relative(cwd, configFile) || configFile
    const [entries, project] = await withSpinner({
      message: 'Reading the registry',
      promise: Promise.all([fetchRegistryIndex({ registry: registryUrl() }), readProject({ cwd, configFile })]),
    })

    const removable = removableEntries({ entries, installed: project.installed })
    if (!named.size && !removable.length) {
      summary('No installed extensions to remove', 'success', ['  The ones that ship with kubb stay.'])

      return
    }
    const picked = named.size ? [...named.keys()] : await selectExtensions(removable)
    if (!picked.length) {
      summary('Remove canceled', 'canceled', ['  No changes made'])

      return
    }
    for (const [index, id] of picked.entries()) {
      // Removing an extension changes the config and the installed packages the next one reads.
      const current = index === 0 ? project : await readProject({ cwd, configFile })
      await removeExtension({ id, input: named.get(id) ?? id, entries, ...current, configFile, configName, cwd, yes, uninstall, dryRun, summary })
    }
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}
