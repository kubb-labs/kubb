import type { CasingOptions } from '@internals/utils'

export { camelCase as camel, pascalCase as pascal } from '@kubb/core'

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
 * Uppercases only the first character of `text`. Unlike `pascal` it never splits words or strips characters.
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
 * `snake('helloWorld') // 'hello_world'`
 */
export function snake(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return words(`${prefix} ${text} ${suffix}`)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter(Boolean)
    .join('_')
}

/**
 * Converts `text` to SCREAMING_SNAKE_CASE.
 *
 * @example
 * `screamingSnake('helloWorld') // 'HELLO_WORLD'`
 */
export function screamingSnake(text: string, { prefix = '', suffix = '' }: CasingOptions = {}): string {
  return snake(text, { prefix, suffix }).toUpperCase()
}
