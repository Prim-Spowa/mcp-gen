/**
 * Comportements du pipeline qui s'arrêtent avant la validation (aucune installation npm).
 */
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { ScriptedIo } from '../../src/io.js';
import { FakeLlm } from '../../src/llm/fake.js';
import { AbortedError, generateFromOpenApi, generateFromText } from '../../src/pipeline.js';
import { UserError } from '../../src/util/errors.js';
import { vatPlan } from '../fixtures/plans.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PETSTORE = path.join(here, '..', 'fixtures', 'petstore.yaml');
const tmp = () => mkdtemp(path.join(tmpdir(), 'mcp-gen-unit-'));

describe('pipeline texte libre', () => {
  it('s\'arrête sans clé API, sans rien créer (US-01)', async () => {
    const cwd = await tmp();
    await expect(
      generateFromText('un MCP qui calcule la TVA', { transport: 'stdio', yes: true }, {
        io: new ScriptedIo(),
        cwd,
        createLlm: () => {
          loadConfig({});
          throw new Error('inatteignable');
        },
      }),
    ).rejects.toBeInstanceOf(UserError);
    expect(await readdir(cwd)).toEqual([]);
  });

  it('refuse un dossier non vide avant tout appel à l\'IA (US-06)', async () => {
    const cwd = await tmp();
    await mkdir(path.join(cwd, 'tva-mcp'));
    await writeFile(path.join(cwd, 'tva-mcp', 'a.txt'), 'existant');
    const llm = new FakeLlm({ plan: () => vatPlan });
    await expect(
      generateFromText('un MCP qui calcule la TVA', { transport: 'stdio', yes: true, name: 'tva-mcp' }, { io: new ScriptedIo(), cwd, createLlm: () => llm }),
    ).rejects.toThrow(/--force/);
    expect(llm.requests).toHaveLength(0);
    expect(await readdir(path.join(cwd, 'tva-mcp'))).toEqual(['a.txt']);
  });

  it('s\'arrête sans fichier si l\'utilisateur refuse le plan (US-04)', async () => {
    const cwd = await tmp();
    const llm = new FakeLlm({ plan: () => vatPlan });
    const io = new ScriptedIo({ confirm: [false] });
    await expect(generateFromText('un MCP qui calcule la TVA', { transport: 'stdio' }, { io, cwd, createLlm: () => llm })).rejects.toBeInstanceOf(
      AbortedError,
    );
    expect(io.messages.some((m) => m.startsWith('block: Plan des outils'))).toBe(true);
    expect(await readdir(cwd)).toEqual([]);
  });

  it('refuse une description trop courte et un nom invalide', async () => {
    const deps = { io: new ScriptedIo(), cwd: await tmp(), createLlm: () => new FakeLlm({}) };
    await expect(generateFromText('tva', { transport: 'stdio' }, deps)).rejects.toThrow(/10 caractères/);
    await expect(generateFromText('un MCP qui calcule la TVA', { transport: 'stdio', name: 'Mon MCP' }, deps)).rejects.toThrow(/kebab-case/);
  });
});

describe('pipeline OpenAPI', () => {
  it('spec invalide : arrêt avant l\'IA, aucun fichier (US-17)', async () => {
    const cwd = await tmp();
    await writeFile(path.join(cwd, 'bad.yaml'), 'openapi: 3.0.0\npaths: []\n');
    await expect(
      generateFromOpenApi('bad.yaml', { transport: 'stdio', yes: true }, {
        io: new ScriptedIo(),
        cwd,
        createLlm: () => {
          throw new Error('IA sollicitée');
        },
      }),
    ).rejects.toBeInstanceOf(UserError);
    expect(await readdir(cwd)).toEqual(['bad.yaml']);
  });

  it('au-delà de 30 opérations : avertit et propose de filtrer (US-16)', async () => {
    const cwd = await tmp();
    const paths: Record<string, unknown> = {};
    for (let i = 0; i < 31; i++) paths[`/r${i}`] = { get: { operationId: `getR${i}`, summary: `Ressource ${i}`, responses: { '200': { description: 'ok' } } } };
    const spec = { openapi: '3.0.3', info: { title: 'Grosse API', version: '1' }, servers: [{ url: 'https://api.test' }], paths };
    await writeFile(path.join(cwd, 'big.json'), JSON.stringify(spec));
    // Sélection manuelle de 2 opérations, puis refus du plan (pour s'arrêter avant l'installation).
    const io = new ScriptedIo({ select: ['manual'], multiselect: [['get_r1', 'get_r2']], confirm: [false] });
    await expect(generateFromOpenApi('big.json', { transport: 'stdio' }, { io, cwd, createLlm: () => new FakeLlm({}) })).rejects.toBeInstanceOf(
      AbortedError,
    );
    expect(io.messages.some((m) => m.includes('31 opérations (seuil : 30)'))).toBe(true);
    const plan = io.messages.find((m) => m.startsWith('block: Plan des outils')) ?? '';
    expect(plan).toContain('Outils (2)');
  });
});
