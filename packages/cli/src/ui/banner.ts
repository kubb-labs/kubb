import { styleText } from 'node:util'

/**
 * Color for each pixel letter of the mascot, in the Kubb World palette: the exact RGB value for a
 * 24-bit terminal and the nearest xterm-256 code for the rest. Fixed values rather than named
 * colors, so a terminal theme cannot repaint it.
 */
type Color = { rgb: [number, number, number]; code: number }

const colors = {
  /** Outline and eyes. */
  k: { rgb: [8, 11, 23], code: 16 },
  /** Highlight on the hood and in the eyes. */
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
} satisfies Record<string, Color>

/**
 * Kubb's head as Kubb World draws it at kubb.dev/game, one letter per pixel and `.` for none. Two
 * rows of pixels become one row of terminal cells, so the pixels stay square.
 */
function pixels(): Array<string> {
  // prettier-ignore
  return [
    '.....kkkkk....',
    '...kkWYYOOkk..',
    '..kYOOOOOOOOk.',
    '.kYOOOrkkkkkOk',
    '.kOOOkPPPPPPkk',
    'kOOOkPWkPPWkPk',
    'kOORkPWkPPWkPk',
    '.kORkPHPkkPPHk',
    '..kRRkPPPPPPk.',
    '...kkOkkkkkk..',
  ]
}

/** The SGR color parameter for a pixel letter: `38` sets the foreground and `48` the background. */
function sgr(layer: 38 | 48, pixel: string, trueColor: boolean): string {
  const color: Color | undefined = (colors as Record<string, Color>)[pixel]
  if (!color) throw new Error(`No color for pixel "${pixel}"`)
  const { rgb, code } = color

  return trueColor ? `${layer};2;${rgb.join(';')}` : `${layer};5;${code}`
}

/**
 * Draws each pair of stacked pixels as one terminal cell. Lines carry no trailing spaces.
 *
 * The background color fills a whole cell, but a font's half-block glyph does not always reach the
 * cell's edge: Apple Terminal with extra line spacing leaves a gap above `▀`, and the lower
 * pixel's color shows through it as a line. So a cell of one color is a space on that background,
 * and a cell of two colors is `▄`, which sits on the cell's bottom edge, over the upper pixel's
 * background.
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
      else if (top === bottom) line += `\x1b[${sgr(48, top, trueColor)}m \x1b[0m`
      else line += `\x1b[${sgr(38, bottom, trueColor)};${sgr(48, top, trueColor)}m▄\x1b[0m`
    }
    lines.push(line.trimEnd())
  }

  return lines
}

// The hoodie's fixed code, so the title is Kubb orange whatever the terminal theme does to `yellow`.
function brand(value: string, bold = false): string {
  return `\x1b[${bold ? '1;' : ''}38;5;${colors.O.code}m${value}\x1b[0m`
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
  // The head is five rows tall and the three lines of text sit beside its middle rows.
  const text = ['', brand(`KUBB v${version}`, true), styleText('gray', title), `${brand('➜')} ${styleText('white', description)}`, '']

  return drawHead()
    .map((line, index) => (text[index] ? `  ${line}  ${text[index]}` : `  ${line}`))
    .join('\n')
}
