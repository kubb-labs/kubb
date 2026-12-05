import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { BUNDLED_PACKAGES, ConfigEditOperation, extensionKinds, editConfig, editConfigFile, findConfigFile, readConfig, readImports } from '@internals/shared'
import { getErrorMessage, pascalCase, read } from '@internals/utils'
import { Diagnostics, readInstalledPackages } from '@kubb/core'
import type { InstalledPackage, RegistryEntry } from '@kubb/core'
import { isInteractiveRun, logIntro } from '../../ui/intro.ts'
import { logBlock, logError, logStep } from '../../ui/log.ts'
import { withSpinner } from '../../ui/spinner.ts'
import { createSummary } from '../../ui/summary.ts'
import {
  byShortId,
  closestIds,
  extensionFilter,
  extensionOption,
  fetchRegistryIndex,
  inDependencyOrder,
  registryUrl,
  summarize,
  toRegistryId,
  toShortId,
} from '../../utils/registry.ts'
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

/**
 * How one id ended, when the ids after it need to know: `canceled` stops the run, and a dry run hands on the config
 * source it planned, since it wrote nothing.
 */
type RemoveResult = 'canceled' | { plannedSource: string } | undefined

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

async function readProject({ cwd, configFile }: { cwd: string; configFile: string }): Promise<Project> {
  const [installed, source] = await Promise.all([readInstalledPackages({ root: cwd }), read(configFile)])

  return { installed, source }
}

/**
 * The ids picked from the installed extensions the registry lists, except adapters and the extensions that ship with
 * `kubb`. Empty when there is nothing to remove, nothing is picked, or the prompt is canceled, after a summary that
 * says which.
 */
async function pickExtensions({
  entries,
  installed,
  summary,
}: {
  entries: Array<RegistryEntry>
  installed: Array<InstalledPackage>
  summary: ReturnType<typeof createSummary>
}): Promise<Array<string>> {
  const packages = new Set(installed.map((item) => item.package))
  const removable = entries
    .filter(
      (entry) => packages.has(entry.artifact.package) && entry.manifest.kind !== extensionKinds.adapter && !BUNDLED_PACKAGES.includes(entry.artifact.package),
    )
    .toSorted(byShortId)
  if (!removable.length) {
    summary('No installed extensions to remove', 'success', ['  Adapters and extensions that ship with kubb are not listed.'])

    return []
  }

  const ids = await clack.autocompleteMultiselect({
    message: 'Pick the extensions to remove',
    options: removable.map((entry) => extensionOption({ id: entry.id, text: summarize(entry.manifest.description) })),
    filter: extensionFilter(removable),
  })
  if (clack.isCancel(ids) || !ids.length) {
    summary('Remove canceled', 'canceled', ['  No changes made'])

    return []
  }

  return ids
}

/**
 * Removes one extension: its checks, preview, confirmation, config edit, uninstall, and its own
 * summary. A failure sets the exit code and ends only this id. Ctrl+C or Esc at the confirmation
 * returns `canceled`, and a plain no skips only this id.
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
}: RemoveExtensionOptions): Promise<RemoveResult> {
  const fail = (title: string, lines: ReadonlyArray<string>): undefined => {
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

      return { plannedSource: preview.source }
    }

    const confirmed = yes || (await clack.confirm({ message: 'Remove it?', initialValue: true }))
    if (clack.isCancel(confirmed) || !confirmed) {
      summary('Remove canceled', 'canceled', [`  ${kind}  ${manifest.name}`, '  No changes made'])

      return clack.isCancel(confirmed) ? 'canceled' : undefined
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
 * which of the installed ones to remove. Runs the ids one after the other, each before the plugins it
 * needs, with its own preview, confirmation, and summary, and keeps a failed id's exit code. Ctrl+C or
 * Esc at a question stops the run. Refuses the adapter, which the config needs, and an extension
 * another one in the config depends on. With `dryRun`, stops after each preview: uninstalls nothing
 * and leaves the config as it is.
 */
export async function run({ ids, configPath, yes, uninstall, dryRun = false }: RemoveOptions): Promise<void> {
  const cwd = process.cwd()
  const summary = createSummary(process.hrtime())
  logIntro({ title: isInteractiveRun({ yes, dryRun }) ? undefined : styleText('bgCyan', styleText('black', ' Kubb Remove ')) })

  try {
    // The list to pick from needs a person at a terminal.
    if (!ids.length && !isInteractiveRun({ yes }))
      throw new Diagnostics.Error({
        code: Diagnostics.code.invalidArgument,
        severity: 'error',
        message: 'Pass registry ids, such as plugin-zod, when using --yes or outside a terminal.',
        help: 'Run `kubb remove plugin-zod --yes`, or run `kubb remove` in a terminal to pick from a list.',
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

    const picked = named.size ? [...named.keys()] : await pickExtensions({ entries, installed: project.installed, summary })
    let current: Project | undefined = project
    // Reversed, so a plugin leaves the config before the plugins it needs.
    for (const [index, id] of inDependencyOrder({ ids: picked, entries }).toReversed().entries()) {
      // The summary of the id before closed its block, so each later id opens one of its own.
      if (index > 0) logIntro({ title: toShortId(id) })
      const idSummary = index === 0 ? summary : createSummary(process.hrtime())
      current ??= await readProject({ cwd, configFile })
      const result = await removeExtension({
        id,
        input: named.get(id) ?? id,
        entries,
        ...current,
        configFile,
        configName,
        cwd,
        yes,
        uninstall,
        dryRun,
        summary: idSummary,
      })
      if (result === 'canceled') return
      // A real run changed the files, so the next id reads them again. A dry run wrote nothing, so the next id previews from the config this one planned.
      current = dryRun ? { ...current, source: result?.plannedSource ?? current.source } : undefined
    }
  } catch (error) {
    logError(getErrorMessage(error))
    summary('Remove failed', 'failed', ['  See the error above'])
    process.exitCode = exitCodeOf(error)
  }
}
