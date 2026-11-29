import { mkdir, readFile, readdir, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_SDK_VERSION } from '../config.js';
import type { Plan, Tool } from '../plan/schema.js';
import { renderReadme } from './readme.js';
import { buildSnippets, DEFAULT_HTTP_PORT, type Transport } from './snippets.js';
import { str, zodExpression } from './zod.js';

/** Fichiers d'un projet : chemin relatif (séparateur « / ») → contenu. */
export type FileMap = Record<string, string>;

/** Versions figées des dépendances communes des projets générés. */
export const GENERATED_VERSIONS = {
  sdk: MCP_SDK_VERSION,
  zod: '^4.6.0',
  typescript: '^7.0.2',
  vitest: '^5.1.2',
  typesNode: '^22.0.0',
} as const;

/** Dossier du template, résolu depuis `src/` (dev) comme depuis `dist/` (paquet installé). */
export function templateDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '..', '..', 'templates', 'mcp-ts');
}

/** Chemins des fichiers écrits par le LLM pour un outil (les seuls qu'il a le droit de modifier). */
export function implPath(tool: Pick<Tool, 'name'>): string {
  return `src/impl/${tool.name}.ts`;
}
export function testPath(tool: Pick<Tool, 'name'>): string {
  return `tests/${tool.name}.test.ts`;
}

function camel(name: string): string {
  return name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

function renderPackageJson(plan: Plan): string {
  const deps: Record<string, string> = {
    '@modelcontextprotocol/sdk': GENERATED_VERSIONS.sdk,
    zod: GENERATED_VERSIONS.zod,
  };
  for (const d of plan.dependencies) deps[d.name] = d.version ?? 'latest';
  const pkg = {
    name: plan.serverName,
    version: '0.1.0',
    description: plan.description,
    private: true,
    type: 'module',
    bin: { [plan.serverName]: 'dist/index.js' },
    scripts: { build: 'tsc', start: 'node dist/index.js', test: 'vitest run' },
    engines: { node: '>=20' },
    dependencies: deps,
    devDependencies: {
      '@types/node': GENERATED_VERSIONS.typesNode,
      typescript: GENERATED_VERSIONS.typescript,
      vitest: GENERATED_VERSIONS.vitest,
    },
  };
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

function renderMeta(plan: Plan): string {
  const auth = plan.auth ?? { type: 'none' };
  return [
    '/** Métadonnées du serveur (générées par mcp-gen depuis le plan). */',
    `export const SERVER_NAME = ${str(plan.serverName)};`,
    "export const SERVER_VERSION = '0.1.0';",
    '',
    "/** Authentification de l'API cible (utilisée par src/lib/http.ts pour les MCP issus d'OpenAPI). */",
    `export const API_AUTH = ${JSON.stringify(auth)} as { type: 'none' } | { type: 'bearer' } | { type: 'basic' } | { type: 'apiKey'; in: 'header' | 'query'; name: string };`,
    '',
  ].join('\n');
}

function renderSchema(tool: Tool): string {
  const fields = tool.params.map((p) => `  ${p.name}: ${zodExpression(p)},`);
  return [
    "import { z } from 'zod';",
    '',
    `/** Paramètres de l'outil \`${tool.name}\` (générés par mcp-gen depuis le plan — ne pas modifier à la main). */`,
    `export const inputSchema = {${fields.length > 0 ? `\n${fields.join('\n')}\n` : ''}};`,
    '',
    '/** Arguments reçus par `run`, déjà validés par le SDK MCP. */',
    'export type Args = z.infer<z.ZodObject<typeof inputSchema>>;',
    '',
    'export const meta = {',
    `  name: ${str(tool.name)},`,
    `  description: ${str(tool.description)},`,
    `  readOnly: ${tool.readOnly},`,
    '} as const;',
    '',
  ].join('\n');
}

function renderToolsIndex(plan: Plan): string {
  const imports: string[] = ["import type { ToolDefinition } from '../lib/types.js';"];
  const entries: string[] = [];
  for (const t of plan.tools) {
    const id = camel(t.name);
    imports.push(`import * as ${id}Schema from '../schemas/${t.name}.js';`);
    imports.push(`import { run as ${id}Run } from '../impl/${t.name}.js';`);
    entries.push(`  { ...${id}Schema.meta, inputSchema: ${id}Schema.inputSchema, run: ${id}Run },`);
  }
  return [
    '/** Liste des outils exposés par le serveur (générée par mcp-gen — ne pas modifier à la main). */',
    ...imports,
    '',
    'export const tools: ToolDefinition[] = [',
    ...entries,
    '];',
    '',
  ].join('\n');
}

function renderIndex(plan: Plan, transport: Transport): string {
  if (transport === 'stdio') {
    return [
      '#!/usr/bin/env node',
      '/** Point d\'entrée du serveur MCP — transport stdio (généré par mcp-gen). */',
      "import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';",
      "import { SERVER_NAME } from './meta.js';",
      "import { createServer } from './server.js';",
      '',
      'const server = createServer();',
      'await server.connect(new StdioServerTransport());',
      '// stdout est réservé au protocole MCP : les messages vont sur stderr.',
      'console.error(`${SERVER_NAME} démarré (stdio)`);',
      '',
    ].join('\n');
  }
  return [
    '#!/usr/bin/env node',
    '/**',
    ' * Point d\'entrée du serveur MCP — transport Streamable HTTP, mode sans état (généré par mcp-gen).',
    ' * Écoute sur 127.0.0.1 par défaut : aucune authentification n\'est mise en place.',
    ' */',
    "import { createServer as createHttpServer, type IncomingMessage } from 'node:http';",
    "import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';",
    "import { SERVER_NAME } from './meta.js';",
    "import { createServer } from './server.js';",
    '',
    `const port = Number(process.env.PORT ?? ${DEFAULT_HTTP_PORT});`,
    "const host = process.env.HOST ?? '127.0.0.1';",
    '',
    'async function readJson(req: IncomingMessage): Promise<unknown> {',
    '  const chunks: Buffer[] = [];',
    '  for await (const chunk of req) chunks.push(chunk as Buffer);',
    '  const raw = Buffer.concat(chunks).toString("utf8");',
    '  return raw ? JSON.parse(raw) : undefined;',
    '}',
    '',
    'function jsonError(code: number, message: string): string {',
    "  return JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null });",
    '}',
    '',
    'const httpServer = createHttpServer(async (req, res) => {',
    "  if ((req.url ?? '').split('?')[0] !== '/mcp') {",
    "    res.writeHead(404, { 'content-type': 'application/json' }).end(jsonError(-32601, 'Not found'));",
    '    return;',
    '  }',
    "  if (req.method !== 'POST') {",
    "    res.writeHead(405, { allow: 'POST', 'content-type': 'application/json' }).end(jsonError(-32000, 'Method not allowed'));",
    '    return;',
    '  }',
    '  try {',
    '    const body = await readJson(req);',
    '    // Mode sans état : un serveur et un transport par requête.',
    '    const server = createServer();',
    '    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });',
    "    res.on('close', () => {",
    '      void transport.close();',
    '      void server.close();',
    '    });',
    '    await server.connect(transport);',
    '    await transport.handleRequest(req, res, body);',
    '  } catch (err) {',
    '    console.error(err);',
    "    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end(jsonError(-32603, 'Internal error'));",
    '  }',
    '});',
    '',
    'httpServer.listen(port, host, () => {',
    '  console.error(`${SERVER_NAME} démarré sur http://${host}:${port}/mcp`);',
    '});',
    '',
  ].join('\n');
}

function renderEnvExample(plan: Plan, transport: Transport): string {
  const lines = ['# Variables d\'environnement du serveur (copiez ce fichier en .env ou dans la config du client MCP).', '# Ne versionnez jamais les vraies valeurs.', ''];
  for (const e of plan.envVars) {
    lines.push(`# ${e.description}${e.required ? '' : ' (optionnelle)'}${e.secret ? ' — SECRET' : ''}`);
    lines.push(`${e.name}=${e.secret ? '' : (e.example ?? '')}`);
    lines.push('');
  }
  if (transport === 'http') {
    lines.push(`# Port et interface d'écoute du serveur HTTP`, `PORT=${DEFAULT_HTTP_PORT}`, 'HOST=127.0.0.1', '');
  }
  return lines.join('\n');
}

/**
 * Rend le squelette complet d'un projet (hors fichiers `src/impl` et `tests`, écrits ensuite).
 * Le résultat ne dépend que du plan et du transport : il est entièrement déterministe.
 */
export async function renderSkeleton(plan: Plan, transport: Transport, projectDir: string): Promise<FileMap> {
  const dir = templateDir();
  const files: FileMap = {};
  const staticFiles: Array<[string, string]> = [
    ['tsconfig.json', 'tsconfig.json'],
    ['gitignore', '.gitignore'],
    ['vitest.config.ts', 'vitest.config.ts'],
    ['src/server.ts', 'src/server.ts'],
    ['src/lib/types.ts', 'src/lib/types.ts'],
    ['src/lib/env.ts', 'src/lib/env.ts'],
  ];
  if (plan.tools.some((t) => t.http)) staticFiles.push(['src/lib/http.ts', 'src/lib/http.ts']);
  for (const [from, to] of staticFiles) files[to] = await readFile(path.join(dir, from), 'utf8');

  const snippets = buildSnippets(plan, projectDir, transport);
  files['package.json'] = renderPackageJson(plan);
  files['src/meta.ts'] = renderMeta(plan);
  files['src/index.ts'] = renderIndex(plan, transport);
  files['src/tools/index.ts'] = renderToolsIndex(plan);
  for (const t of plan.tools) files[`src/schemas/${t.name}.ts`] = renderSchema(t);
  files['.env.example'] = renderEnvExample(plan, transport);
  files['mcp-config.json'] = `${JSON.stringify({ transport, claudeDesktop: snippets.claudeDesktop, claudeCode: snippets.claudeCode }, null, 2)}\n`;
  files['README.md'] = renderReadme(plan, transport, snippets);
  files['mcp-gen.plan.json'] = `${JSON.stringify({ transport, plan }, null, 2)}\n`;
  return files;
}

/** Écrit les fichiers dans le dossier du projet (crée les sous-dossiers). */
export async function writeFiles(projectDir: string, files: FileMap): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(projectDir, ...rel.split('/'));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
}

/** Indique si le dossier existe et contient au moins un élément. */
export async function isNonEmptyDir(dir: string): Promise<boolean> {
  try {
    const s = await stat(dir);
    if (!s.isDirectory()) return true; // un fichier porte déjà ce nom : on refuse aussi
    return (await readdir(dir)).length > 0;
  } catch {
    return false;
  }
}

/** Vide le dossier (option --force). */
export async function clearDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}
