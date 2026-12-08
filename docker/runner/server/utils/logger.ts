export type LogContext = Record<string, string | number | boolean | null | undefined>
type LogLevel = 'info' | 'success' | 'warn' | 'error'

const consoleMethod: Record<LogLevel, (message: string) => void> = {
  info: console.info,
  success: console.log,
  warn: console.warn,
  error: console.error,
}

function formatContext(ctx?: LogContext): string {
  return Object.entries(ctx ?? {})
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined && entry[1] !== null)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(' ')
}

function log(level: LogLevel, tag: string, message?: string, ctx?: LogContext) {
  const context = formatContext(ctx)
  consoleMethod[level](`${message !== undefined ? `[${tag}] ${message}` : `[${tag}]`}${context ? ` ${context}` : ''}`)
}

/** Renders `[tag] message key="value"`, matching Kubb Studio's own server logger. */
export const logger = {
  info: (tag: string, message?: string, ctx?: LogContext) => log('info', tag, message, ctx),
  success: (tag: string, message?: string, ctx?: LogContext) => log('success', tag, message, ctx),
  warn: (tag: string, message?: string, ctx?: LogContext) => log('warn', tag, message, ctx),
  error: (tag: string, message?: string, ctx?: LogContext) => log('error', tag, message, ctx),
}

/**
 * Keeps an error message whole for the log, and masks `token` wherever the message contains it.
 * The mask keeps enough of both ends to recognize which token it is. A token of 12 characters or
 * fewer stays as it is: masking it would hide everything and identify nothing.
 */
export function maskToken({ message, token }: { message: string; token: string | undefined }): string {
  if (!token || token.length <= 12) return message
  return message.replaceAll(token, `${token.slice(0, 8)}…${token.slice(-4)}`)
}
