import { defined } from '@internals/utils'
import type { Readable, Writable } from 'node:stream'
import { styleText } from 'node:util'
import { AutocompletePrompt } from '@clack/core'
import { isCancel, limitOptions, S_BAR, S_BAR_END, S_CHECKBOX_INACTIVE, S_CHECKBOX_SELECTED, settings, symbol } from '@clack/prompts'

/**
 * One row of {@link groupedPicker}.
 */
export type PickerOption = { value: string; label: string }

/**
 * A titled section of {@link groupedPicker}. A section without options is left out.
 */
export type PickerGroup = { title: string; options: Array<PickerOption> }

type GroupedOption = PickerOption & { group: string }

// What `render` reads of the prompt, as clack hands it over.
type Prompt = Omit<AutocompletePrompt<GroupedOption>, 'prompt'>

// The guide bar that starts a line, in `color`, or nothing when clack draws no guide.
function bar(color: 'gray' | 'yellow' | 'cyan', glyph = S_BAR): string {
  return settings.withGuide ? styleText(color, glyph) : ''
}

// The prompt once it ends: the message, then how many were picked, or the search struck through.
function renderClosed({ prompt, title }: { prompt: Prompt; title: string }): string {
  const result =
    prompt.state === 'submit' ? styleText('dim', `${prompt.selectedValues.length} items selected`) : styleText(['strikethrough', 'dim'], prompt.userInput)

  return `${title}${settings.withGuide ? `${bar('gray')}  ` : ''}${result}`
}

// The search line, then a line for no matches or for a validation error.
function searchLines({ prompt, total, prefix }: { prompt: Prompt; total: number; prefix: string }): Array<string> {
  const shown = prompt.filteredOptions.length
  const matches = shown !== total ? styleText('dim', ` (${shown} matches)`) : ''
  const search = prompt.isNavigating ? styleText('dim', prompt.userInput) : prompt.userInputWithCursor
  const notes = [...(shown === 0 && prompt.userInput ? ['No matches found'] : []), ...(prompt.state === 'error' ? [prompt.error] : [])]

  return [`${prefix}${styleText('dim', 'Search:')} ${search}${matches}`, ...notes.map((note) => `${prefix}${styleText('yellow', note)}`)]
}

function keyHints(prompt: Prompt): string {
  return [
    `${styleText('dim', '↑/↓')} to navigate`,
    `${styleText('dim', prompt.isNavigating ? 'Space/Tab:' : 'Tab:')} select`,
    `${styleText('dim', 'Enter:')} confirm`,
    `${styleText('dim', 'Type:')} to search`,
  ].join(' • ')
}

// A row, with the title of its group on the line above when it is the first visible row of that group.
function renderRow({ prompt, option, active }: { prompt: Prompt; option: GroupedOption; active: boolean }): string {
  const index = prompt.filteredOptions.indexOf(option)
  const first = index === 0 || defined(prompt.filteredOptions[index - 1]).group !== option.group
  const checkbox = prompt.selectedValues.includes(option.value) ? styleText('green', S_CHECKBOX_SELECTED) : styleText('dim', S_CHECKBOX_INACTIVE)
  const row = `${checkbox} ${active ? option.label : styleText('dim', option.label)}`
  if (!first) return row

  return `${index === 0 ? '' : '\n'}${styleText('bold', option.group)}\n${row}`
}

function render({ prompt, message, total, output }: { prompt: Prompt; message: string; total: number; output: Writable | undefined }): string {
  const title = `${settings.withGuide ? `${bar('gray')}\n` : ''}${symbol(prompt.state)}  ${message}\n`
  if (prompt.state === 'submit' || prompt.state === 'cancel') return renderClosed({ prompt, title })

  const color = prompt.state === 'error' ? 'yellow' : 'cyan'
  const prefix = settings.withGuide ? `${bar(color)}  ` : ''
  const header = [...`${title}${bar(color)}`.split('\n'), ...searchLines({ prompt, total, prefix })]
  const footer = [`${prefix}${keyHints(prompt)}`, bar(color, S_BAR_END)]
  const rows = limitOptions({
    cursor: prompt.cursor,
    options: prompt.filteredOptions,
    ...(output && { output }),
    rowPadding: header.length + footer.length,
    style: (option, active) => renderRow({ prompt, option, active }),
  })

  return [...header, ...rows.map((row) => `${prefix}${row}`), ...footer].join('\n')
}

/**
 * A multi-select with a search line, like `clack.autocompleteMultiselect`, that shows each group under its title, in the
 * order given. A title shows above the first row of its group that matches the search. Returns the picked values, or
 * undefined when the person cancels.
 */
export function groupedPicker({
  message,
  groups,
  filter,
  input,
  output,
}: {
  message: string
  groups: Array<PickerGroup>
  filter: (search: string, option: PickerOption) => boolean
  /**
   * The streams to read keys from and draw on. Default to `process.stdin` and `process.stdout`.
   */
  input?: Readable | undefined
  output?: Writable | undefined
}): Promise<Array<string> | undefined> {
  const options: Array<GroupedOption> = groups.flatMap((group) => group.options.map((option) => ({ ...option, group: group.title })))

  const prompt = new AutocompletePrompt<GroupedOption>({
    options,
    multiple: true,
    filter,
    ...(input && { input }),
    ...(output && { output }),
    render() {
      return render({ prompt: this, message, total: options.length, output })
    },
  })

  // `multiple` makes the value the picked ids.
  return prompt.prompt().then((value) => {
    if (isCancel(value)) return undefined

    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
  })
}
