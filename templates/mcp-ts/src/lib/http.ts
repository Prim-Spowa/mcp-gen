/**
 * Client HTTP générique des outils issus d'une spec OpenAPI (fichier issu du template mcp-gen).
 * L'URL de base et les identifiants sont lus dans les variables d'environnement à chaque appel.
 */
import { API_AUTH } from '../meta.js';
import { requireEnv } from './env.js';
import type { ToolResult } from './types.js';

export interface ParamBinding {
  /** Nom du paramètre côté outil MCP (snake_case). */
  readonly name: string;
  /** Nom du paramètre dans l'API. */
  readonly original: string;
  readonly in: 'path' | 'query' | 'header' | 'body';
  /** Type de contenu du corps s'il n'est pas JSON : la valeur est alors envoyée telle quelle. */
  readonly contentType?: string;
}

export interface ApiCall {
  readonly method: string;
  readonly path: string;
  readonly params: readonly ParamBinding[];
  readonly args: Record<string, unknown>;
}

const MAX_ERROR_BODY = 2_000;

function applyAuth(headers: Record<string, string>, query: URLSearchParams): void {
  switch (API_AUTH.type) {
    case 'none':
      return;
    case 'bearer':
      headers.authorization = `Bearer ${requireEnv('API_TOKEN')}`;
      return;
    case 'basic': {
      const credentials = `${requireEnv('API_USERNAME')}:${requireEnv('API_PASSWORD')}`;
      headers.authorization = `Basic ${Buffer.from(credentials).toString('base64')}`;
      return;
    }
    case 'apiKey':
      if (API_AUTH.in === 'header') headers[API_AUTH.name.toLowerCase()] = requireEnv('API_TOKEN');
      else query.set(API_AUTH.name, requireEnv('API_TOKEN'));
      return;
  }
}

/** Appelle l'API et renvoie le corps de la réponse (JSON décodé si possible). */
export async function callApi(call: ApiCall): Promise<ToolResult> {
  const base = requireEnv('API_BASE_URL').replace(/\/+$/, '');
  let path = call.path;
  const query = new URLSearchParams();
  const headers: Record<string, string> = { accept: 'application/json' };
  let body: string | undefined;

  for (const p of call.params) {
    const value = call.args[p.name];
    if (value === undefined || value === null) continue;
    switch (p.in) {
      case 'path':
        path = path.replace(`{${p.original}}`, encodeURIComponent(String(value)));
        break;
      case 'query':
        if (Array.isArray(value)) for (const v of value) query.append(p.original, String(v));
        else query.append(p.original, typeof value === 'object' ? JSON.stringify(value) : String(value));
        break;
      case 'header':
        headers[p.original.toLowerCase()] = String(value);
        break;
      case 'body':
        if (p.contentType && !/json/i.test(p.contentType)) {
          body = typeof value === 'string' ? value : JSON.stringify(value);
          headers['content-type'] = p.contentType;
        } else {
          body = JSON.stringify(value);
          headers['content-type'] = 'application/json';
        }
        break;
    }
  }
  const missing = path.match(/\{([^}]+)\}/);
  if (missing) throw new Error(`Paramètre de chemin manquant : ${missing[1]}`);

  applyAuth(headers, query);
  const qs = query.toString();
  const url = `${base}${path}${qs ? `?${qs}` : ''}`;

  const response = await fetch(url, { method: call.method, headers, body });
  const text = await response.text();
  let data: unknown = text;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // réponse non JSON : renvoyée telle quelle
    }
  } else {
    data = { status: response.status };
  }
  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} ${response.statusText} sur ${call.method} ${call.path} : ${text.slice(0, MAX_ERROR_BODY)}`,
    );
  }
  return data as ToolResult;
}
