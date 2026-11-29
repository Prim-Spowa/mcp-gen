import type { Auth, Plan, Tool } from '../plan/schema.js';
import { implPath, testPath, type FileMap } from '../template/render.js';
import { sampleValue, str } from '../template/zod.js';

const TEST_BASE_URL = 'https://api.example.test';

function renderImpl(tool: Tool): string {
  const http = tool.http;
  if (!http) throw new Error(`Outil ${tool.name} sans liaison HTTP`);
  return [
    `/** Outil \`${tool.name}\` : ${http.method} ${http.path} (généré par mcp-gen depuis la spec OpenAPI). */`,
    `import type { Args } from '../schemas/${tool.name}.js';`,
    "import { callApi, type ParamBinding } from '../lib/http.js';",
    "import type { ToolResult } from '../lib/types.js';",
    '',
    `const PARAMS: readonly ParamBinding[] = ${JSON.stringify(http.params)};`,
    '',
    'export async function run(args: Args): Promise<ToolResult> {',
    `  return callApi({ method: ${str(http.method)}, path: ${str(http.path)}, params: PARAMS, args });`,
    '}',
    '',
  ].join('\n');
}

function authStubs(auth: Auth | undefined): string[] {
  switch (auth?.type) {
    case 'bearer':
    case 'apiKey':
      return ["    vi.stubEnv('API_TOKEN', 'test-token');"];
    case 'basic':
      return ["    vi.stubEnv('API_USERNAME', 'test-user');", "    vi.stubEnv('API_PASSWORD', 'test-password');"];
    default:
      return [];
  }
}

function authAssertion(auth: Auth | undefined): string[] {
  switch (auth?.type) {
    case 'bearer':
      return ["    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-token');"];
    case 'apiKey':
      return auth.in === 'header'
        ? [`    expect((init.headers as Record<string, string>)[${str(auth.name.toLowerCase())}]).toBe('test-token');`]
        : [`    expect(new URL(String(url)).searchParams.get(${str(auth.name)})).toBe('test-token');`];
    case 'basic':
      return ["    expect((init.headers as Record<string, string>).authorization).toMatch(/^Basic /);"];
    default:
      return [];
  }
}

function renderTest(tool: Tool, auth: Auth | undefined): string {
  const http = tool.http;
  if (!http) throw new Error(`Outil ${tool.name} sans liaison HTTP`);
  const required = tool.params.filter((p) => p.required);
  const args = `{ ${required.map((p) => `${p.name}: ${sampleValue(p)}`).join(', ')} }`;
  const staticPrefix = http.path.split('{')[0] ?? '';
  return [
    `/** Tests de l'outil \`${tool.name}\` (générés par mcp-gen) : fetch est simulé, aucun appel réseau. */`,
    "import { beforeEach, describe, expect, it, vi } from 'vitest';",
    `import { run } from '../src/impl/${tool.name}.js';`,
    '',
    'const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });',
    '',
    `describe(${str(tool.name)}, () => {`,
    '  beforeEach(() => {',
    `    vi.stubEnv('API_BASE_URL', ${str(TEST_BASE_URL)});`,
    ...authStubs(tool.http ? auth : undefined),
    '  });',
    '',
    `  it(${str(`appelle ${http.method} ${http.path}`)}, async () => {`,
    '    const fetchMock = vi.fn(async (_url: string | URL, _init?: RequestInit) => ok());',
    "    vi.stubGlobal('fetch', fetchMock);",
    `    const result = await run(${args});`,
    '    expect(result).toEqual({ ok: true });',
    '    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];',
    `    expect(String(url).startsWith(${str(TEST_BASE_URL + staticPrefix)})).toBe(true);`,
    "    expect(String(url)).not.toContain('{');",
    `    expect(init.method).toBe(${str(http.method)});`,
    ...authAssertion(auth),
    '  });',
    '',
    "  it('remonte les erreurs HTTP', async () => {",
    "    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500, statusText: 'Server Error' })));",
    `    await expect(run(${args})).rejects.toThrow(/HTTP 500/);`,
    '  });',
    '});',
    '',
  ].join('\n');
}

/** Implémentations et tests déterministes de tous les outils HTTP du plan. */
export function generateHttpToolFiles(plan: Plan): FileMap {
  const files: FileMap = {};
  for (const tool of plan.tools) {
    if (!tool.http) continue;
    files[implPath(tool)] = renderImpl(tool);
    files[testPath(tool)] = renderTest(tool, plan.auth);
  }
  return files;
}
