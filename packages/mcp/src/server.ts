import { ValibotJsonSchemaAdapter } from '@tmcp/adapter-valibot'
import { StdioTransport } from '@tmcp/transport-stdio'
import { McpServer } from 'tmcp'
import { version } from '../package.json'
import { session } from './session.ts'
import { generateTool } from './tools/generate.ts'
import { validateTool } from './tools/validate.ts'

/**
 * The tools the server registers: `kubb_generate` and `kubb_validate`. The rest of the `kubb` CLI stays a
 * CLI command, and run history, lookup, and agents live in the Kubb Studio MCP server.
 */
export const tools = [generateTool, validateTool]

/**
 * Builds the Kubb MCP server with the `kubb_generate` and `kubb_validate` tools.
 *
 * @example
 * `const server = createMcpServer()`
 */
export function createMcpServer() {
  const server = new McpServer({ name: 'Kubb', version }, { adapter: new ValibotJsonSchemaAdapter(), capabilities: { tools: {} } })
  server.tools(tools)
  session.bind(server)
  return server
}

/**
 * Starts the Kubb MCP server over stdio, the transport every local MCP client
 * (Claude, Copilot, editors) uses when it launches the server as a subprocess.
 */
export function startServer() {
  const server = createMcpServer()
  new StdioTransport(server).listen()
  return server
}
