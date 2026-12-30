import { PassThrough } from 'node:stream'
import { stripVTControlCharacters } from 'node:util'
import { S_BAR, S_CHECKBOX_INACTIVE } from '@clack/prompts'
import { describe, expect, it } from 'vitest'
import { groupedPicker } from './grouped-picker.ts'

function terminal() {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => input })
  const output = Object.assign(new PassThrough(), { columns: 100, rows: 30, isTTY: true })
  const frames: Array<string> = []
  output.on('data', (chunk: Buffer) => frames.push(stripVTControlCharacters(chunk.toString())))
  const press = (key: string) => new Promise<void>((resolve) => setImmediate(() => resolve(void input.write(key))))

  return { input, output, frames, press, screen: () => frames.join('') }
}

const option = (value: string) => ({ value, label: value })

describe('groupedPicker', () => {
  it('shows each group under its title, and returns the picked values', async () => {
    const { input, output, press, screen } = terminal()
    const picked = groupedPicker({
      message: 'Pick',
      groups: [
        { title: 'Official', options: [option('plugin-axios'), option('plugin-zod')] },
        { title: 'Community', options: [option('acme/plugin-x')] },
        { title: 'Empty', options: [] },
      ],
      filter: (search, { value }) => value.includes(search),
      input,
      output,
    })

    await press('\u001b[B')
    await press(' ')
    await press('\u001b[B')
    await press(' ')
    await press('\r')

    expect(await picked).toStrictEqual(['plugin-zod', 'acme/plugin-x'])
    const lines = screen()
      .split('\n')
      .map((line) => line.trimEnd())
    const first = lines.indexOf(`${S_BAR}  Official`)
    expect(lines.slice(first, first + 6)).toStrictEqual(
      ['Official', `${S_CHECKBOX_INACTIVE} plugin-axios`, `${S_CHECKBOX_INACTIVE} plugin-zod`, '', 'Community', `${S_CHECKBOX_INACTIVE} acme/plugin-x`].map(
        (line) => `${S_BAR}  ${line}`.trimEnd(),
      ),
    )
    expect(screen()).not.toContain('Empty')
  })

  it('keeps a title only above the rows that match the search', async () => {
    const { input, output, frames, press } = terminal()
    const picked = groupedPicker({
      message: 'Pick',
      groups: [
        { title: 'Official', options: [option('plugin-zod')] },
        { title: 'Community', options: [option('acme/plugin-x')] },
      ],
      filter: (search, { value }) => value.includes(search),
      input,
      output,
    })

    frames.length = 0
    await press('acme')
    const frame = frames.join('')
    await press('\u0003')

    expect(await picked).toBeUndefined()
    expect(frame).toContain('Community')
    expect(frame).not.toContain('Official')
  })
})
