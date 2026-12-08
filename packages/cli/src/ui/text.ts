/** Counts a noun, so a message never reads `1 files`. */
export function pluralize(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//.test(value)
}
