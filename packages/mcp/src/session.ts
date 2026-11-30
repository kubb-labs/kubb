import type { createMcpServer } from './server.ts'

export type Server = ReturnType<typeof createMcpServer>

/**
 * The server this process serves on, so a tool can report progress and read who calls it. A tool receives only its
 * arguments, and the stdio server runs one server per process. Unbound when a test calls a tool directly, and then
 * progress is not sent.
 */
class McpSession {
  #server: Server | null = null

  bind(server: Server | null): void {
    this.#server = server
  }

  /**
   * Sends a `notifications/progress` for the call being handled, when the client asked for progress with a
   * `progressToken`. `progress` must grow with each call, up to `total`.
   */
  progress({ progress, total, message }: { progress: number; total: number; message: string }): void {
    this.#server?.progress(progress, total, message)
  }

  /** Whether the client is Claude Code, which registers as `claude-code` and renders ANSI colors in a tool result. */
  isClaudeCode(): boolean {
    const name = this.#server?.ctx.sessionInfo?.clientInfo?.name
    return typeof name === 'string' && /^claude[ -]code/i.test(name)
  }
}

export function createMcpSession(): McpSession {
  return new McpSession()
}

export const session = createMcpSession()
