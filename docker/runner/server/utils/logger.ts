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

/** Renders `[tag] message key="value"`, matching Kubb Studio's own server logger. */
class Logger {
  info(tag: string, message?: string, ctx?: LogContext): void {
    this.#log('info', tag, message, ctx)
  }

  success(tag: string, message?: string, ctx?: LogContext): void {
    this.#log('success', tag, message, ctx)
  }

  warn(tag: string, message?: string, ctx?: LogContext): void {
    this.#log('warn', tag, message, ctx)
  }

  error(tag: string, message?: string, ctx?: LogContext): void {
    this.#log('error', tag, message, ctx)
  }

  #log(level: LogLevel, tag: string, message?: string, ctx?: LogContext): void {
    const context = formatContext(ctx)

    consoleMethod[level](`${message !== undefined ? `[${tag}] ${message}` : `[${tag}]`}${context ? ` ${context}` : ''}`)
  }
}

export type { Logger }

export function createLogger(): Logger {
  return new Logger()
}

export const logger = createLogger()

/**
 * Keeps an error message whole for the log, and masks `token` wherever the message contains it.
 * The mask keeps enough of both ends to recognize which token it is. A token of 12 characters or
 * fewer stays as it is: masking it would hide everything and identify nothing.
 */
export function maskToken({ message, token }: { message: string; token: string | undefined }): string {
  if (!token || token.length <= 12) return message

  return message.replaceAll(token, `${token.slice(0, 8)}…${token.slice(-4)}`)
}
