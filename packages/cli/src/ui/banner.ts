import { styleText } from 'node:util'

/**
 * Color for each pixel letter of the mascot, in the Kubb World palette: the exact RGB value for a
 * 24-bit terminal and the nearest xterm-256 code for the rest. Fixed values rather than named
 * colors, so a terminal theme cannot repaint it.
 */
const colors: Record<string, { rgb: [number, number, number]; code: number }> = {
  /** Eyes. */
  k: { rgb: [8, 11, 23], code: 16 },
  /** Highlight on the hood. */
  W: { rgb: [255, 243, 206], code: 230 },
  /** Lit edge of the hood. */
  Y: { rgb: [255, 218, 102], code: 221 },
  /** Hoodie. */
  O: { rgb: [236, 123, 39], code: 208 },
  /** Hoodie in shadow. */
  R: { rgb: [216, 93, 31], code: 166 },
  /** Shadow where the hood meets the face. */
  r: { rgb: [147, 47, 26], code: 88 },
  /** Face. */
  P: { rgb: [255, 191, 127], code: 216 },
  /** Blush. */
  H: { rgb: [255, 128, 85], code: 209 },
}

/**
 * Kubb's head after Kubb World at kubb.dev/game, one letter per pixel and `.` for none. Two rows
 * of pixels become one row of terminal cells, so the pixels stay square. It has no outline and is
 * only three cells tall: a terminal with extra line spacing shows its background between rows, and
 * a dark outline or more rows would add to those lines.
 */
function pixels(): Array<string> {
  // prettier-ignore
  return [
    '..WYOOO.',
    '.YOOOOOO',
    'OOOrPPPP',
    'OOPkPPkP',
    'ORPHPPPH',
    '.RRPPPP.',
  ]
}

/** The SGR color parameter for a pixel letter: `38` sets the foreground and `48` the background. */
function sgr(layer: 38 | 48, pixel: string, trueColor: boolean): string {
  const { rgb, code } = colors[pixel]!

  return trueColor ? `${layer};2;${rgb.join(';')}` : `${layer};5;${code}`
}

/**
 * Draws each pair of stacked pixels as one half-block glyph: the upper pixel is the foreground of
 * `▀` and the lower one the background. Lines carry no trailing spaces.
 */
function drawHead(): Array<string> {
  const rows = pixels()
  const trueColor = process.stdout.hasColors?.(2 ** 24) ?? false
  const lines: Array<string> = []

  for (let y = 0; y < rows.length; y += 2) {
    let line = ''
    for (let x = 0; x < rows[y]!.length; x++) {
      const top = rows[y]![x]!
      const bottom = rows[y + 1]![x]!
      if (top === '.' && bottom === '.') line += ' '
      else if (bottom === '.') line += `\x1b[${sgr(38, top, trueColor)}m▀\x1b[0m`
      else if (top === '.') line += `\x1b[${sgr(38, bottom, trueColor)}m▄\x1b[0m`
      else line += `\x1b[${sgr(38, top, trueColor)};${sgr(48, bottom, trueColor)}m▀\x1b[0m`
    }
    lines.push(line.trimEnd())
  }

  return lines
}

/**
 * Generates the Kubb mascot welcome banner as an ANSI-colored string: the head with the version,
 * title, and description beside it.
 *
 * @example
 * ```ts
 * console.log(getIntro({ title: 'kubb.config.ts', description: 'generating…', version: '5.0.0' }))
 * ```
 */
export function getIntro({
  title,
  description,
  version,
}: {
  /**
   * Name of the active configuration or tool being started.
   */
  title: string
  /**
   * Short subtitle shown next to the arrow prompt.
   */
  description: string
  /**
   * Kubb version string rendered in the header.
   */
  version: string
}): string {
  // The hoodie's fixed code, so the title is Kubb orange whatever the terminal theme does to `yellow`.
  const brand = (value: string, bold = false) => `\x1b[${bold ? '1;' : ''}38;5;${colors.O!.code}m${value}\x1b[0m`
  // The head is three rows tall, one for each line of text.
  const text = [brand(`KUBB v${version}`, true), styleText('gray', title), `${brand('➜')} ${styleText('white', description)}`]

  return drawHead()
    .map((line, index) => (text[index] ? `  ${line}  ${text[index]}` : `  ${line}`))
    .join('\n')
}
