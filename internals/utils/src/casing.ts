import { memo } from './promise.ts'

export type CasingOptions = {
  /** Text prepended before casing is applied. */
  prefix?: string
  /** Text appended before casing is applied. */
  suffix?: string
}

// Character classes of ASCII. A symbol is any code without another class, and a word keeps it until the end.
const symbol = 0
const lower = 1
const upper = 2
const digit = 3
const separator = 4

const charClasses = new Uint8Array(128)
for (let code = 97; code <= 122; code++) charClasses[code] = lower
for (let code = 65; code <= 90; code++) charClasses[code] = upper
for (let code = 48; code <= 57; code++) charClasses[code] = digit
for (const char of ' \t\n\v\f\r-_./\\:') charClasses[char.charCodeAt(0)] = separator

const symbols = /[^a-zA-Z0-9]/g

// A status range such as `2xx` stays one word.
function isStatusRange(text: string, index: number): boolean {
  return text.charCodeAt(index) === 120 && text.charCodeAt(index + 1) === 120 && charClasses[text.charCodeAt(index + 2)] !== lower
}

// A word starts at a separator's end and inside a segment at `petType`, `sensor2Reading`, `HTTPResponse`, and `v1beta`.
function endsWord(text: string, index: number, previous: number, current: number): boolean {
  if (current === separator) return true
  if (current === upper) return previous === lower || previous === digit || (previous === upper && charClasses[text.charCodeAt(index + 1)] === lower)

  return current === lower && previous === digit && !isStatusRange(text, index)
}

// The first word of camelCase starts in lowercase, unless it has no lowercase letters, such as `HTTP` or `2D`.
function caseCamelHead(word: string): string {
  const head = word.charCodeAt(0)
  if (charClasses[head] !== upper) return word
  if (word.length > 1 && word === word.toUpperCase()) return word

  return String.fromCharCode(head + 32) + word.slice(1)
}

function caseWord(word: string, isCamelHead: boolean): string {
  if (isCamelHead) return caseCamelHead(word)

  const head = word.charCodeAt(0)

  return charClasses[head] === lower ? String.fromCharCode(head - 32) + word.slice(1) : word
}

// Most names have no symbol, and the pattern costs as much as the rest of the pass.
function removeSymbols(text: string, hasSymbol: boolean): string {
  return hasSymbol ? text.replace(symbols, '') : text
}

/**
 * Cases ASCII text in one pass over its character codes, about five times faster than `convertWithPatterns` and with the same result.
 * Returns `undefined` for text with a character outside ASCII.
 *
 * These helpers take positional parameters on purpose: they run for every character or word of every name.
 */
function convertAscii(text: string, pascal: boolean): string | undefined {
  let result = ''
  let wordStart = -1
  let isCamelHead = !pascal
  let hasSymbol = false
  let previous = separator

  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    if (code > 127) return undefined

    const current = charClasses[code]!
    if (wordStart !== -1 && endsWord(text, index, previous, current)) {
      result += caseWord(text.slice(wordStart, index), isCamelHead)
      isCamelHead = false
      wordStart = -1
    }
    if (wordStart === -1 && current !== separator) wordStart = index
    hasSymbol ||= current === symbol
    previous = current
  }
  if (wordStart !== -1) result += caseWord(text.slice(wordStart), isCamelHead)

  return removeSymbols(result, hasSymbol)
}

/**
 * Cases any text with patterns. Splits on word boundaries (spaces, hyphens, underscores, dots, slashes, colons)
 * and capitalizes each word according to `pascal`.
 *
 * When `pascal` is `true` the first word is also capitalized (PascalCase), otherwise only subsequent words are.
 */
function convertWithPatterns(text: string, pascal: boolean): string {
  return text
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
    .replace(symbols, '')
}

function convert(text: string, pascal: boolean): string {
  return convertAscii(text, pascal) ?? convertWithPatterns(text, pascal)
}

// Plugins case the same names on every visit. Results sit under their casing, prefix, and suffix, keyed by the
// text alone, so a cache hit builds no key string. Clearing at the limit bounds a long-running host.
const maxCachedTexts = 100_000
const caches = { camel: new Map<string, Map<string, Map<string, string>>>(), pascal: new Map<string, Map<string, Map<string, string>>>() }
let cachedTexts = 0

// Both helpers take positional parameters on purpose: an options object per call adds about 100 MB of allocation on a large spec.
function textCache(pascal: boolean, { prefix = '', suffix = '' }: CasingOptions): Map<string, string> {
  const bySuffix = memo(pascal ? caches.pascal : caches.camel, prefix, () => new Map<string, Map<string, string>>())

  return memo(bySuffix, suffix, () => new Map<string, string>())
}

function toCamelOrPascal(text: string, options: CasingOptions, pascal: boolean): string {
  const cached = textCache(pascal, options).get(text)
  if (cached !== undefined) return cached

  if (cachedTexts >= maxCachedTexts) {
    caches.camel.clear()
    caches.pascal.clear()
    cachedTexts = 0
  }
  const { prefix = '', suffix = '' } = options
  const value = convert(`${prefix} ${text} ${suffix}`, pascal)
  textCache(pascal, options).set(text, value)
  cachedTexts++

  return value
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
export function camelCase(text: string, options: CasingOptions = {}): string {
  return toCamelOrPascal(text, options, false)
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
export function pascalCase(text: string, options: CasingOptions = {}): string {
  return toCamelOrPascal(text, options, true)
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
