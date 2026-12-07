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
  input?: Readable
  output?: Writable
}): Promise<Array<string> | undefined> {
  const options: Array<GroupedOption> = groups.flatMap((group) => group.options.map((option) => ({ ...option, group: group.title })))

  const prompt = new AutocompletePrompt<GroupedOption>({
    options,
    multiple: true,
    filter,
    input,
    output,
    render() {
      const guide = settings.withGuide
      const title = `${guide ? `${styleText('gray', S_BAR)}\n` : ''}${symbol(this.state)}  ${message}\n`
      if (this.state === 'submit')
        return `${title}${guide ? `${styleText('gray', S_BAR)}  ` : ''}${styleText('dim', `${this.selectedValues.length} items selected`)}`
      if (this.state === 'cancel') return `${title}${guide ? `${styleText('gray', S_BAR)}  ` : ''}${styleText(['strikethrough', 'dim'], this.userInput)}`

      const color = this.state === 'error' ? 'yellow' : 'cyan'
      const bar = guide ? `${styleText(color, S_BAR)}  ` : ''
      const matches = this.filteredOptions.length !== options.length ? styleText('dim', ` (${this.filteredOptions.length} matches)`) : ''
      const search = this.isNavigating ? styleText('dim', this.userInput) : this.userInputWithCursor
      const header = [
        ...`${title}${guide ? styleText(color, S_BAR) : ''}`.split('\n'),
        `${bar}${styleText('dim', 'Search:')} ${search}${matches}`,
        ...(this.filteredOptions.length === 0 && this.userInput ? [`${bar}${styleText('yellow', 'No matches found')}`] : []),
        ...(this.state === 'error' ? [`${bar}${styleText('yellow', this.error)}`] : []),
      ]
      const keys = [
        `${styleText('dim', '↑/↓')} to navigate`,
        `${styleText('dim', this.isNavigating ? 'Space/Tab:' : 'Tab:')} select`,
        `${styleText('dim', 'Enter:')} confirm`,
        `${styleText('dim', 'Type:')} to search`,
      ]
      const footer = [`${bar}${keys.join(' • ')}`, guide ? styleText(color, S_BAR_END) : '']
      const rows = limitOptions({
        cursor: this.cursor,
        options: this.filteredOptions,
        output,
        rowPadding: header.length + footer.length,
        // A row that starts a group carries the group's title on the line above it.
        style: (option, active) => {
          const index = this.filteredOptions.indexOf(option)
          const first = index === 0 || this.filteredOptions[index - 1]!.group !== option.group
          const checkbox = this.selectedValues.includes(option.value) ? styleText('green', S_CHECKBOX_SELECTED) : styleText('dim', S_CHECKBOX_INACTIVE)
          const row = `${checkbox} ${active ? option.label : styleText('dim', option.label)}`

          return first ? `${index === 0 ? '' : '\n'}${styleText('bold', option.group)}\n${row}` : row
        },
      })

      return [...header, ...rows.map((row) => `${bar}${row}`), ...footer].join('\n')
    },
  })

  // `multiple` makes the value the picked ids.
  return prompt.prompt().then((value) => (isCancel(value) ? undefined : ((value as Array<string> | undefined) ?? [])))
}
