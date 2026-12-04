export type ToolResult = { isError?: boolean; content: Array<{ type: string; text?: string }> }

/**
 * Calls a tool's handler directly and joins its text parts.
 */
export async function callTool<TInput>(definition: unknown, input: TInput): Promise<{ isError: boolean; text: string }> {
  const { execute } = definition as { execute: (input: TInput) => Promise<ToolResult> }
  const result = await execute(input)
  return { isError: Boolean(result.isError), text: result.content.map((part) => part.text ?? '').join('\n') }
}
