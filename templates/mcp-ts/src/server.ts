/**
 * Création du serveur MCP (fichier issu du template mcp-gen — ne pas modifier).
 * Chaque outil de `src/tools/index.ts` est enregistré ; ses erreurs sont renvoyées
 * au client sous forme de résultat `isError` plutôt que de faire tomber le serveur.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { SERVER_NAME, SERVER_VERSION } from './meta.js';
import type { ToolResult } from './lib/types.js';
import { tools } from './tools/index.js';

/** Convertit la valeur renvoyée par un outil en résultat MCP textuel. */
export function toCallToolResult(result: ToolResult): CallToolResult {
  const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
  return { content: [{ type: 'text', text }] };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { readOnlyHint: tool.readOnly },
      },
      async (args: Record<string, unknown>): Promise<CallToolResult> => {
        try {
          return toCallToolResult(await tool.run(args));
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return { isError: true, content: [{ type: 'text', text: `Erreur : ${message}` }] };
        }
      },
    );
  }
  return server;
}
