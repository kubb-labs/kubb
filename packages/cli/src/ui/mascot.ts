import { stripVTControlCharacters } from 'node:util'
import { isInteractiveRun, isRichOutput } from '@kubb/core/internal/terminal'
import { getIntro } from './banner.ts'

function bannerIntro(version: string, command: string): string {
  return getIntro({ title: 'Turn your API spec into type-safe code', description: `kubb ${command}`, version })
}

/** Whether the mascot can be drawn: a rich, 256-color terminal wide enough that no line wraps and throws off a redraw. */
function canDrawMascot(version: string, command: string): boolean {
  if (!isRichOutput() || !process.stdout.hasColors(256)) return false

  return stripVTControlCharacters(bannerIntro(version, command))
    .split('\n')
    .every((line) => line.length <= process.stdout.columns)
}

/**
 * Whether the CLI prints the mascot before a command runs. Only the long-running ones get it: a Studio
 * session or pairing, and `add`, `update` or `init` while they ask questions. Quick commands print only
 * their result, and `generate` plays its own animated banner.
 */
export function wantsMascot({ commandPath, values }: { commandPath: ReadonlyArray<string>; values: Record<string, unknown> }): boolean {
  const [command, subCommand] = commandPath
  if (values.help || values.version) return false
  if (command === 'studio') return subCommand === undefined || subCommand === 'start' || subCommand === 'pair'
  if (command === 'add' || command === 'update' || command === 'init') return isInteractiveRun({ yes: values.yes, dryRun: values.dryRun ?? values['dry-run'] })

  return false
}

/**
 * The still Kubb mascot with the version and the running command, such as `studio start`, or a
 * single version line where the terminal cannot draw it. Commands print it as their header; it
 * draws at once, with no wake-up frames.
 */
export function getBanner(version: string, command: string): string {
  return canDrawMascot(version, command) ? `\n${bannerIntro(version, command)}` : `Kubb CLI v${version}`
}
