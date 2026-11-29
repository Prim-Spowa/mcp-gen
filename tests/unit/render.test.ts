import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { codegenFixture } from '../fixtures/codegen.js';
import { generateToolCode, toolFilesToMap } from '../../src/codegen/codegen.js';
import { FakeLlm } from '../../src/llm/fake.js';
import { formatSummary, renderFailureReport } from '../../src/report/report.js';
import { isNonEmptyDir, renderSkeleton } from '../../src/template/render.js';
import { buildSnippets } from '../../src/template/snippets.js';
import { sampleValue, zodExpression } from '../../src/template/zod.js';
import { vatPlan } from '../fixtures/plans.js';

const planWithEnv = {
  ...vatPlan,
  envVars: [
    { name: 'BASE_DIR', description: 'Dossier racine', secret: false, required: true, example: '/srv/data' },
    { name: 'API_TOKEN', description: 'Jeton', secret: true, required: true, example: 'NE-PAS-UTILISER' },
  ],
  tools: [{ ...vatPlan.tools[0]!, envVars: ['BASE_DIR', 'API_TOKEN'], readOnly: false }, vatPlan.tools[1]!],
};

describe('expressions Zod', () => {
  it('traduit chaque type de paramètre', () => {
    expect(zodExpression({ name: 'a', type: 'integer', description: 'x', required: true })).toBe('z.number().int().describe("x")');
    expect(zodExpression({ name: 'a', type: 'string', enum: ['x', 'y'], description: 'd', required: false })).toBe(
      'z.enum(["x", "y"]).optional().describe("d")',
    );
    expect(zodExpression({ name: 'a', type: 'array', items: 'number', description: 'd', required: true })).toBe(
      'z.array(z.number()).describe("d")',
    );
    expect(zodExpression({ name: 'a', type: 'string', description: 'guillemet " et \n retour', required: true })).toContain('\\"');
    expect(sampleValue({ name: 'status', type: 'string', enum: ['sold'], description: 'd', required: true })).toBe('"sold"');
  });
});

describe('squelette (US-07)', () => {
  it('rend tous les fichiers attendus', async () => {
    const files = await renderSkeleton(planWithEnv, 'stdio', '/tmp/tva-mcp');
    for (const f of ['package.json', 'tsconfig.json', '.gitignore', 'README.md', '.env.example', 'mcp-config.json', 'src/index.ts', 'src/server.ts', 'src/meta.ts', 'src/tools/index.ts', 'src/schemas/ht_to_ttc.ts']) {
      expect(files[f], f).toBeDefined();
    }
    expect(files['src/lib/http.ts']).toBeUndefined();
    const pkg = JSON.parse(files['package.json']!);
    expect(pkg.dependencies['@modelcontextprotocol/sdk']).toBe('1.32.2');
    expect(files['src/tools/index.ts']).toContain("import { run as htToTtcRun } from '../impl/ht_to_ttc.js';");
  });
  it('.env.example ne contient jamais la valeur d\'exemple d\'un secret', async () => {
    const files = await renderSkeleton(planWithEnv, 'stdio', '/tmp/tva-mcp');
    expect(files['.env.example']).toContain('BASE_DIR=/srv/data');
    expect(files['.env.example']).toContain('API_TOKEN=\n');
    expect(files['.env.example']).not.toContain('NE-PAS-UTILISER');
  });
  it('README : outils, variables et section Données traitées (US-10)', async () => {
    const files = await renderSkeleton(planWithEnv, 'http', '/tmp/tva-mcp');
    const readme = files['README.md']!;
    expect(readme).toContain('### `ht_to_ttc`');
    expect(readme).toContain('| `amount` | number | oui | Montant HT |');
    expect(readme).toContain('## Données traitées');
    expect(readme).toContain('| `ht_to_ttc` | Aucune donnée lue ni envoyée : calcul local. |');
    expect(readme).toContain('pas d\'authentification');
    expect(files['src/index.ts']).toContain('StreamableHTTPServerTransport');
  });
});

describe('snippets de configuration', () => {
  it('stdio : commande node, variables, commande Claude Code', () => {
    const s = buildSnippets(planWithEnv, '/tmp/tva-mcp', 'stdio');
    const entry = (s.claudeDesktop.mcpServers as Record<string, { args: string[]; env: Record<string, string> }>)['tva-mcp']!;
    expect(entry.args).toEqual([path.join('/tmp/tva-mcp', 'dist', 'index.js')]);
    expect(entry.env).toEqual({ BASE_DIR: '/srv/data', API_TOKEN: '<à renseigner>' });
    expect(s.claudeCode).toBe('claude mcp add tva-mcp -e BASE_DIR=/srv/data -e API_TOKEN="<à renseigner>" -- node /tmp/tva-mcp/dist/index.js');
  });
  it('http : URL locale', () => {
    const s = buildSnippets(vatPlan, '/tmp/tva-mcp', 'http');
    expect(s.claudeCode).toBe('claude mcp add --transport http tva-mcp http://127.0.0.1:3000/mcp');
  });
});

describe('génération du code (ST-05)', () => {
  it('écrit uniquement les fichiers autorisés', () => {
    const map = toolFilesToMap(
      [
        { tool: 'ht_to_ttc', impl: 'a', test: 'b' },
        { tool: '../../etc/passwd', impl: 'x', test: 'y' },
      ],
      vatPlan.tools,
    );
    expect(Object.keys(map)).toEqual(['src/impl/ht_to_ttc.ts', 'tests/ht_to_ttc.test.ts']);
  });
  it('envoie au modèle le plan, le contrat et les schémas', async () => {
    const skeleton = await renderSkeleton(vatPlan, 'stdio', '/tmp/x');
    const llm = new FakeLlm({ codegen: () => codegenFixture });
    const files = await generateToolCode(llm, vatPlan, skeleton);
    expect(Object.keys(files)).toHaveLength(4);
    const prompt = llm.requests[0]!.prompt;
    expect(prompt).toContain('export const inputSchema');
    expect(prompt).toContain('requireEnv');
    expect(prompt).toContain('Implement these tools now: ht_to_ttc, ttc_to_ht');
  });
  it('découpe en lots de 5 outils', async () => {
    const tools = Array.from({ length: 7 }, (_, i) => ({ ...vatPlan.tools[0]!, name: `outil_${i}` }));
    const plan = { ...vatPlan, tools };
    const skeleton = await renderSkeleton(plan, 'stdio', '/tmp/x');
    const llm = new FakeLlm({ codegen: () => ({ files: [{ tool: 'outil_0', impl: 'a', test: 'b' }] }) });
    await generateToolCode(llm, plan, skeleton);
    expect(llm.requests).toHaveLength(2);
  });
});

describe('rapports (US-13, US-19)', () => {
  const outcome = {
    plan: vatPlan,
    projectDir: '/tmp/tva-mcp',
    transport: 'stdio' as const,
    validation: {
      ok: false,
      steps: [{ step: 'build' as const, ok: false, durationMs: 1200, details: 'error TS2322' }],
      failed: { step: 'build' as const, ok: false, durationMs: 1200, details: 'error TS2322' },
    },
    repairAttempts: 3,
    diagnoses: ['a', 'b', 'c'],
    durationMs: 75_000,
    usage: { inputTokens: 12_345, outputTokens: 678, calls: 5 },
    snippets: buildSnippets(vatPlan, '/tmp/tva-mcp', 'stdio'),
  };
  it('résumé : statut, tokens, durée', () => {
    const s = formatSummary(outcome);
    expect(s).toContain('❌ MCP NON VALIDÉ');
    expect(s).toContain('1 min 15 s');
    expect(s).toMatch(/12\s345 en entrée/);
    expect(s).toContain('GENERATION-REPORT.md');
  });
  it('rapport d\'échec : étape, erreurs, diagnostics', () => {
    const r = renderFailureReport(outcome);
    expect(r).toContain('NON VALIDÉ');
    expect(r).toContain('error TS2322');
    expect(r).toContain('3. c');
  });
});

describe('dossier de sortie (US-06)', () => {
  it('détecte un dossier non vide', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'out-'));
    expect(await isNonEmptyDir(dir)).toBe(false);
    expect(await isNonEmptyDir(path.join(dir, 'absent'))).toBe(false);
    expect(await isNonEmptyDir(path.dirname(dir))).toBe(true);
  });
});
