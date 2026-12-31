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

function formatLine(tag: string, message?: string, ctx?: LogContext): string {
  const context = formatContext(ctx)

  return `${message !== undefined ? `[${tag}] ${message}` : `[${tag}]`}${context ? ` ${context}` : ''}`
}

class Logger {
  info(tag: string, message?: string, ctx?: LogContext): void {
    consoleMethod.info(formatLine(tag, message, ctx))
  }

  success(tag: string, message?: string, ctx?: LogContext): void {
    consoleMethod.success(formatLine(tag, message, ctx))
  }

  warn(tag: string, message?: string, ctx?: LogContext): void {
    consoleMethod.warn(formatLine(tag, message, ctx))
  }

  error(tag: string, message?: string, ctx?: LogContext): void {
    consoleMethod.error(formatLine(tag, message, ctx))
  }
}

function createLogger(): Logger {
  return new Logger()
}

/**
 * Renders `[tag] message key="value"`, matching Kubb Studio's own server logger.
 */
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

/**
 * Drops the credentials, query string, and fragment from every http(s) URL in `text`. A presigned input URL carries its
 * signature in the query string, so a message that names the input must not reach the log whole.
 */
export function redactUrls(text: string): string {
  // Credentials can hold a quote or an `@`, so they end at the last `@` before the path.
  return text.replace(/https?:\/\/(?:[^\s/?#]*@)?[^\s"'`<>]+/gi, (match) => {
    if (!URL.canParse(match)) return match
    const url = new URL(match)
    url.username = ''
    url.password = ''
    url.search = ''
    url.hash = ''
    return url.href
  })
}
