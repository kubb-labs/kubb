import { memo } from './promise.ts'

export type CasingOptions = {
  /** Text prepended before casing is applied. */
  prefix?: string
  /** Text appended before casing is applied. */
  suffix?: string
}

const LOWER = 1
const UPPER = 2
const DIGIT = 3
const SEPARATOR = 4

// The kind of each ASCII character. Zero marks a character the result drops.
const kinds = new Uint8Array(128)
for (let code = 97; code <= 122; code++) kinds[code] = LOWER
for (let code = 65; code <= 90; code++) kinds[code] = UPPER
for (let code = 48; code <= 57; code++) kinds[code] = DIGIT
for (const separator of ' \t\n\v\f\r-_./\\:') kinds[separator.charCodeAt(0)] = SEPARATOR

// Whether a word starts at `at`, as in `petType`, `sensor2Reading`, and `HTTPResponse`. A status range such as `2xx` stays one word.
function startsWord(text: string, at: number, kind: number | undefined): boolean {
  const before = kinds[text.charCodeAt(at - 1)]
  if (kind === UPPER) return before === LOWER || before === DIGIT || (before === UPPER && kinds[text.charCodeAt(at + 1)] === LOWER)
  if (kind !== LOWER || before !== DIGIT) return false
  return !(text.startsWith('xx', at) && kinds[text.charCodeAt(at + 2)] !== LOWER)
}

// Whether the word that began at `start` ends before `at`: at a separator, or where the next word starts.
function endsWord(text: string, at: number, start: number, kind: number | undefined): boolean {
  return kind === SEPARATOR || (at > start && startsWord(text, at, kind))
}

// The word from `start` to `end`, starting with a capital unless `lowerHead`. An all-caps word keeps its case.
function toWord(text: string, start: number, end: number, lowerHead: boolean): string {
  let hasLower = false
  let isClean = true
  for (let i = start; i < end; i++) {
    const kind = kinds[text.charCodeAt(i)]
    if (kind === LOWER) hasLower = true
    if (kind === 0) isClean = false
  }
  const head = lowerHead ? text.charAt(start).toLowerCase() : text.charAt(start).toUpperCase()
  const word = end - start > 1 && !hasLower ? text.slice(start, end) : head + text.slice(start + 1, end)
  return isClean ? word : word.replace(/[^a-zA-Z0-9]/g, '')
}

// `convertAny` in one pass, for ASCII text. Nearly every name in a spec is ASCII, and a large spec has tens of thousands of them.
function convertAscii(text: string, pascal: boolean): string | undefined {
  let result = ''
  let lowerHead = !pascal
  let start = 0
  for (let at = 0; at <= text.length; at++) {
    // A space after the last character ends the last word.
    const code = at < text.length ? text.charCodeAt(at) : 32
    if (code > 127) return undefined
    const kind = kinds[code]
    if (!endsWord(text, at, start, kind)) continue
    if (at > start) {
      result += toWord(text, start, at, lowerHead)
      lowerHead = false
    }
    start = kind === SEPARATOR ? at + 1 : at
  }
  return result
}

/**
 * Shared implementation for camelCase and PascalCase conversion.
 * Splits on common word boundaries (spaces, hyphens, underscores, dots, slashes, colons)
 * and capitalizes each word according to `pascal`.
 *
 * When `pascal` is `true` the first word is also capitalized (PascalCase), otherwise only subsequent words are.
 */
function convert(text: string, pascal: boolean): string {
  return convertAscii(text, pascal) ?? convertAny(text, pascal)
}

// `convert` for any text. `convertAscii` gives the same result for ASCII.
function convertAny(text: string, pascal: boolean): string {
  return (
    text
      .trim()
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      // A status range such as `2xx` stays one word.
      .replace(/(\d)(?!xx(?![a-z]))([a-z])/g, '$1 $2')
      .split(/[\s\-_./\\:]+/)
      .filter(Boolean)
      .map((word, i) => {
        if (word.length > 1 && word === word.toUpperCase()) return word
        const head = i === 0 && !pascal ? word.charAt(0).toLowerCase() : word.charAt(0).toUpperCase()
        return head + word.slice(1)
      })
      .join('')
      .replace(/[^a-zA-Z0-9]/g, '')
  )
}

// Plugins case the same names on every visit. Clearing at the limit bounds a long-running host.
const cache = memo.create<string, string>({ max: 100_000 })

function toCamelOrPascal(text: string, pascal: boolean): string {
  const key = `${pascal ? 'P' : 'c'}${text}`
  return memo(cache, key, () => convert(text, pascal))
}

/**
 * Converts `text` to camelCase.
 *
 * @example Word boundaries
 * `camelCase('hello-world') // 'helloWorld'`
 *
 * @example With a prefix
 * `camelCase('tag', { prefix: 'create' }) // 'createTag'`
 */
export function camelCase(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return toCamelOrPascal(`${prefix} ${text} ${suffix}`, false)
}

/**
 * Converts `text` to PascalCase.
 *
 * @example Word boundaries
 * `pascalCase('hello-world') // 'HelloWorld'`
 *
 * @example With a suffix
 * `pascalCase('tag', { suffix: 'schema' }) // 'TagSchema'`
 */
export function pascalCase(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return toCamelOrPascal(`${prefix} ${text} ${suffix}`, true)
}

// A word starts at `petType`, `sensor2Reading`, and `HTTPResponse`, while `IDs` and `OAuth` stay whole
const wordStart = /(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z]{2})(?=[A-Z][a-z]{2})/

// A segment without lowercase letters, such as `COOL` or `2D`, stays one word, so a snake_case name is left unchanged.
function words(text: string): Array<string> {
  return text
    .split(/[\s\-_./\\:]+/)
    .filter(Boolean)
    .flatMap((segment) => (segment === segment.toUpperCase() ? segment : segment.split(wordStart)))
}

/**
 * Uppercases only the first character of `text`. Unlike `pascalCase` it never splits words or strips characters.
 *
 * @example
 * `capitalize('getPetById') // 'GetPetById'`
 */
export function capitalize(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

/**
 * Converts `text` to snake_case.
 *
 * @example
 * `snakeCase('helloWorld') // 'hello_world'`
 */
export function snakeCase(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return words(`${prefix} ${text} ${suffix}`)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter(Boolean)
    .join('_')
}

/**
 * Converts `text` to SCREAMING_SNAKE_CASE.
 *
 * @example
 * `screamingSnakeCase('helloWorld') // 'HELLO_WORLD'`
 */
export function screamingSnakeCase(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return snakeCase(text, { prefix, suffix }).toUpperCase()
}
