/**
 * Test de bout en bout du squelette (ST-03 + ST-07) : un MCP écrit « à la main »
 * à partir du template doit s'installer, compiler, passer ses tests et exposer ses outils.
 * Nécessite l'accès au registre npm (≈ 30 s).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { renderSkeleton, writeFiles } from '../../src/template/render.js';
import { validateProject } from '../../src/validate/validate.js';
import { vatFiles, vatPlan } from '../fixtures/plans.js';

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

async function makeProject(transport: 'stdio' | 'http'): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), `mcp-gen-skel-${transport}-`));
  dirs.push(dir);
  const files = await renderSkeleton(vatPlan, transport, dir);
  for (const [name, f] of Object.entries(vatFiles)) {
    files[`src/impl/${name}.ts`] = f.impl;
    files[`tests/${name}.test.ts`] = f.test;
  }
  await writeFiles(dir, files);
  return dir;
}

describe('squelette du MCP généré', () => {
  it('valide un MCP stdio de bout en bout', { timeout: 300_000 }, async () => {
    const dir = await makeProject('stdio');
    const result = await validateProject({ projectDir: dir, plan: vatPlan, transport: 'stdio' });
    expect(result.failed?.details ?? '').toBe('');
    expect(result.ok).toBe(true);
    expect(result.exposedTools?.sort()).toEqual(['ht_to_ttc', 'ttc_to_ht']);
  });

  it('valide un MCP HTTP de bout en bout', { timeout: 300_000 }, async () => {
    const dir = await makeProject('http');
    const result = await validateProject({ projectDir: dir, plan: vatPlan, transport: 'http' });
    expect(result.failed?.details ?? '').toBe('');
    expect(result.ok).toBe(true);
    expect(result.exposedTools?.sort()).toEqual(['ht_to_ttc', 'ttc_to_ht']);
  });

  it('détecte un outil manquant dans l\'implémentation', { timeout: 300_000 }, async () => {
    const dir = await makeProject('stdio');
    const brokenPlan = { ...vatPlan, tools: [...vatPlan.tools] };
    // On supprime l'implémentation d'un outil : l'étape « contrat » doit échouer.
    await rm(path.join(dir, 'src/impl/ttc_to_ht.ts'));
    const result = await validateProject({ projectDir: dir, plan: brokenPlan, transport: 'stdio' });
    expect(result.ok).toBe(false);
    expect(result.failed?.step).toBe('contract');
    expect(result.failed?.details).toContain('src/impl/ttc_to_ht.ts');
  });
});
