import path from 'node:path';
import type { Plan } from '../plan/schema.js';

export type Transport = 'stdio' | 'http';

export const DEFAULT_HTTP_PORT = 3000;

/** Valeur indicative à placer dans les snippets pour chaque variable d'environnement. */
function placeholder(e: Plan['envVars'][number]): string {
  return e.secret ? '<à renseigner>' : (e.example ?? '<à renseigner>');
}

export interface ConfigSnippets {
  claudeDesktop: Record<string, unknown>;
  claudeCode: string;
}

/**
 * Snippets de branchement du MCP dans Claude Desktop (`claude_desktop_config.json`)
 * et Claude Code (commande `claude mcp add`).
 */
export function buildSnippets(plan: Plan, projectDir: string, transport: Transport): ConfigSnippets {
  const entry = path.join(path.resolve(projectDir), 'dist', 'index.js');
  const env = Object.fromEntries(plan.envVars.map((e) => [e.name, placeholder(e)]));

  if (transport === 'http') {
    const url = `http://127.0.0.1:${DEFAULT_HTTP_PORT}/mcp`;
    return {
      // Claude Desktop ne lit pas directement une URL dans son fichier de configuration :
      // le pont `mcp-remote` relaie le serveur HTTP en stdio.
      claudeDesktop: { mcpServers: { [plan.serverName]: { command: 'npx', args: ['-y', 'mcp-remote', url] } } },
      claudeCode: `claude mcp add --transport http ${plan.serverName} ${url}`,
    };
  }

  const envFlags = plan.envVars.map((e) => `-e ${e.name}=${quoteShell(placeholder(e))}`).join(' ');
  return {
    claudeDesktop: {
      mcpServers: {
        [plan.serverName]: { command: 'node', args: [entry], ...(plan.envVars.length > 0 ? { env } : {}) },
      },
    },
    claudeCode: `claude mcp add ${plan.serverName}${envFlags ? ` ${envFlags}` : ''} -- node ${quoteShell(entry)}`,
  };
}

function quoteShell(value: string): string {
  return /^[\w./:@-]+$/.test(value) ? value : `"${value.replace(/(["\\$`])/g, '\\$1')}"`;
}
