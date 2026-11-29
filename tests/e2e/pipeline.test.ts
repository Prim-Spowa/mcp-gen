/**
 * Tests de bout en bout du pipeline avec l'IA simulée (FakeLlm) :
 * - texte libre : plan → code → validation, avec un cycle de correction automatique ;
 * - OpenAPI Petstore : 100 % des opérations exposées (critère de réception n° 2) ;
 * - échec persistant : rapport d'échec après 3 tentatives.
 * Nécessite l'accès au registre npm (≈ 1 à 2 min).
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { ScriptedIo } from '../../src/io.js';
import { FakeLlm } from '../../src/llm/fake.js';
import { generateFromOpenApi, generateFromText } from '../../src/pipeline.js';
import { vatFiles, vatPlan } from '../fixtures/plans.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PETSTORE = path.join(here, '..', 'fixtures', 'petstore.yaml');
const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});
async function workdir(): Promise<string> {
  const d = await mkdtemp(path.join(tmpdir(), 'mcp-gen-e2e-'));
  dirs.push(d);
  return d;
}

describe('pipeline texte libre', () => {
  it('génère, détecte une erreur de compilation, la corrige et valide', { timeout: 300_000 }, async () => {
    const cwd = await workdir();
    // Première version volontairement fausse (erreur de type) : la réparation doit la corriger.
    const llm = new FakeLlm({
      plan: () => vatPlan,
      codegen: () => ({
        files: [
          { tool: 'ht_to_ttc', impl: vatFiles.ht_to_ttc.impl.replace('const rate = args.rate ?? 20;', 'const rate: string = args.rate ?? 20;'), test: vatFiles.ht_to_ttc.test },
          { tool: 'ttc_to_ht', ...vatFiles.ttc_to_ht },
          // Un outil hors plan doit être ignoré.
          { tool: 'evil', impl: 'export {}', test: 'it("x", () => {})' },
        ],
      }),
      repair: (req) => {
        expect(req.prompt).toContain('step "build"');
        return { diagnosis: 'Mauvais type pour rate.', files: [{ tool: 'ht_to_ttc', ...vatFiles.ht_to_ttc }] };
      },
    });
    const io = new ScriptedIo({ confirm: [true] });
    const outcome = await generateFromText(
      'un MCP qui calcule la TVA HT et TTC',
      { transport: 'stdio' },
      { io, cwd, createLlm: () => llm },
    );
    expect(outcome.validation.failed?.details ?? '').toBe('');
    expect(outcome.validation.ok).toBe(true);
    expect(outcome.repairAttempts).toBe(1);
    expect(outcome.projectDir).toBe(path.join(cwd, 'calcule-tva-ht-ttc-mcp'));
    expect(outcome.usage.calls).toBe(3);
    expect(io.messages.some((m) => m.startsWith('confirm:'))).toBe(true);
    await expect(readFile(path.join(outcome.projectDir, 'src/impl/evil.ts'), 'utf8')).rejects.toThrow();
    const readme = await readFile(path.join(outcome.projectDir, 'README.md'), 'utf8');
    expect(readme).toContain('## Données traitées');
    const config = JSON.parse(await readFile(path.join(outcome.projectDir, 'mcp-config.json'), 'utf8'));
    expect(config.claudeDesktop.mcpServers['calcule-tva-ht-ttc-mcp'].command).toBe('node');
  });

  it('produit un rapport d\'échec après 3 tentatives infructueuses', { timeout: 300_000 }, async () => {
    const cwd = await workdir();
    const broken = { tool: 'ht_to_ttc', impl: 'export async function run(): Promise<number> { return "x"; }\n', test: vatFiles.ht_to_ttc.test };
    const llm = new FakeLlm({
      plan: () => vatPlan,
      codegen: () => ({ files: [broken, { tool: 'ttc_to_ht', ...vatFiles.ttc_to_ht }] }),
      repair: () => ({ diagnosis: 'Tentative sans effet.', files: [broken] }),
    });
    const outcome = await generateFromText('un MCP qui calcule la TVA', { transport: 'stdio', yes: true, name: 'tva-ko' }, {
      io: new ScriptedIo(),
      cwd,
      createLlm: () => llm,
    });
    expect(outcome.validation.ok).toBe(false);
    expect(outcome.repairAttempts).toBe(3);
    const report = await readFile(path.join(outcome.projectDir, 'GENERATION-REPORT.md'), 'utf8');
    expect(report).toContain('NON VALIDÉ');
    expect(report).toContain('compilation TypeScript');
  });
});

describe('pipeline OpenAPI', () => {
  it('expose 100 % des opérations Petstore, sans appel à l\'IA', { timeout: 300_000 }, async () => {
    const cwd = await workdir();
    const outcome = await generateFromOpenApi(PETSTORE, { transport: 'stdio', yes: true }, {
      io: new ScriptedIo(),
      cwd,
      createLlm: () => {
        throw new Error('l\'IA ne doit pas être sollicitée');
      },
    });
    expect(outcome.validation.failed?.details ?? '').toBe('');
    expect(outcome.validation.ok).toBe(true);
    expect(outcome.plan.tools).toHaveLength(19);
    expect(outcome.validation.exposedTools).toHaveLength(19);
    expect(outcome.usage.calls).toBe(0);
  });

  it('applique une consigne de filtrage et le transport HTTP', { timeout: 300_000 }, async () => {
    const cwd = await workdir();
    const llm = new FakeLlm({
      filter: () => ({ keep: ['find_pets_by_status', 'get_pet_by_id', 'inexistant'], reason: 'lecture des animaux' }),
    });
    const outcome = await generateFromOpenApi(
      PETSTORE,
      { transport: 'http', yes: true, instruction: 'uniquement la lecture des animaux', name: 'pets-lecture' },
      { io: new ScriptedIo(), cwd, createLlm: () => llm },
    );
    expect(outcome.validation.ok).toBe(true);
    expect(outcome.validation.exposedTools?.sort()).toEqual(['find_pets_by_status', 'get_pet_by_id']);
  });
});
