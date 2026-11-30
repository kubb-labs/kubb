import type { createMcpServer } from './server.ts'

export type Server = ReturnType<typeof createMcpServer>

/**
 * The server this process serves on, so a tool can report progress and read who calls it. A tool receives only its
 * arguments, and the stdio server runs one server per process. Unset when a test calls a tool directly, and then
 * progress is not sent.
 */
let current: Server | undefined

export function bindServer(server: Server): void {
  current = server
}

/**
 * Sends a `notifications/progress` for the call being handled, when the client asked for progress with a
 * `progressToken`. `progress` must grow with each call, up to `total`.
 */
export function reportProgress({ progress, total, message }: { progress: number; total: number; message: string }): void {
  current?.progress(progress, total, message)
}

/**
 * Whether the client is Claude Code, whose terminal renders ANSI colors in a tool result. It registers as `claude-code`;
 * a client chooses its own name, so one that names itself so gets colors.
 */
export function isClaudeCode(): boolean {
  const name = current?.ctx.sessionInfo?.clientInfo?.name
  return typeof name === 'string' && /^claude[ -]code/i.test(name)
}
