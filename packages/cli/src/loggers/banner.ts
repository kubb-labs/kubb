import { styleText } from 'node:util'
import { formatMs } from '@internals/utils'

/**
 * xterm-256 color for each pixel letter of the mascot. Fixed codes rather than named colors, so a
 * terminal theme cannot repaint it.
 */
const colors: Record<string, number> = {
  /** Hoodie. */
  O: 208,
  /** Shadow where the hood meets the face. */
  R: 166,
  /** Face. */
  F: 223,
  /** Eyes. */
  K: 16,
  /** Blush. */
  B: 217,
  /** Mouth. */
  M: 131,
}

/**
 * The kid in the orange hoodie from the Kubb logo, one letter per pixel and `.` for none. Each
 * 2 × 2 block becomes one terminal cell, so a block holds at most two colors.
 */
function pixels(): Array<string> {

  // prettier-ignore
  return [
    '....OOOOOOOOOO....',
    '..OORRRRRRRRRROO..',
    '..OOFFFFFFFFFFOO..',
    'OOFFFFKFFFFKFFFFOO',
    'OOFFBBFFMMFFBBFFOO',
    '..OOOOFFFFFFOOOO..',
  ]
}

/**
 * Quadrant glyphs indexed by which quarters are filled: top left 1, top right 2, bottom left 4,
 * bottom right 8.
 */
const quadrants = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'

/**
 * Draws each 2 × 2 block of pixels as one quadrant glyph. The glyph's filled quarters take the first
 * color in the block and the rest take the other.
 */
function drawHead(): Array<string> {
  const rows = pixels()
  const lines: Array<string> = []

  for (let y = 0; y < rows.length; y += 2) {
    let line = ''
    for (let x = 0; x < rows[y]!.length; x += 2) {
      const block = [rows[y]![x]!, rows[y]![x + 1]!, rows[y + 1]![x]!, rows[y + 1]![x + 1]!]
      const fg = block.find((pixel) => pixel in colors)
      if (!fg) {
        line += ' '
        continue
      }
      const bg = colors[block.find((pixel) => pixel !== fg) ?? '.']
      const mask = block.reduce((bits, pixel, index) => (pixel === fg ? bits | (1 << index) : bits), 0)
      line += `\x1b[38;5;${colors[fg]}${bg === undefined ? '' : `;48;5;${bg}`}m${quadrants[mask]}\x1b[0m`
    }
    lines.push(line)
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
  const brand = (value: string, bold = false) => `\x1b[${bold ? '1;' : ''}38;5;${colors.O}m${value}\x1b[0m`
  const text = [brand(`KUBB v${version}`, true), styleText('gray', title), `${brand('➜')} ${styleText('white', description)}`]

  return drawHead()
    .map((line, index) => `  ${line}  ${text[index]}`)
    .join('\n')
}

/**
 * Formats a millisecond duration with a threshold-based ANSI color.
 * `≤ 500 ms` → green · `≤ 1 000 ms` → yellow · `> 1 000 ms` → red.
 *
 * @example
 * ```ts
 * formatMsWithColor(200)  // '\x1b[32m200ms\x1b[39m'
 * formatMsWithColor(800)  // '\x1b[33m800ms\x1b[39m'
 * formatMsWithColor(1500) // '\x1b[31m1.5s\x1b[39m'
 * ```
 */
export function formatMsWithColor(ms: number): string {
  const formatted = formatMs(ms)
  if (ms <= 500) return styleText('green', formatted)
  if (ms <= 1000) return styleText('yellow', formatted)

  return styleText('red', formatted)
}

/**
 * A `size`-cell progress bar: `done` of `total` as filled cells, the rest light. Any progress shows
 * at least one cell, and only a finished bar fills the last one.
 */
export function formatBar(done: number, total: number, size = 20): string {
  const filled = !done ? 0 : done >= total ? size : Math.min(size - 1, Math.max(1, Math.round((done / total) * size)))
  return styleText('magenta', '█'.repeat(filled)) + styleText('dim', '░'.repeat(size - filled))
}
