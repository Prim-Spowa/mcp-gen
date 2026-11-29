import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { FakeLlm } from '../../src/llm/fake.js';
import { generateHttpToolFiles } from '../../src/openapi/codegen.js';
import { convertOpenApi, selectTools } from '../../src/openapi/convert.js';
import { filterOperations } from '../../src/openapi/filter.js';
import { readOpenApi, type OpenApiDocument } from '../../src/openapi/read.js';
import { PlanSchema } from '../../src/plan/schema.js';
import { UserError } from '../../src/util/errors.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PETSTORE = path.join(here, '..', 'fixtures', 'petstore.yaml');

describe('lecture de spec (US-17)', () => {
  it('lit et déréférence Petstore', async () => {
    const api = await readOpenApi(PETSTORE);
    expect(api.info.title).toContain('Petstore');
  });
  it('refuse un fichier absent ou invalide', async () => {
    await expect(readOpenApi('/nulle/part.yaml')).rejects.toBeInstanceOf(UserError);
    const dir = await mkdtemp(path.join(tmpdir(), 'spec-'));
    const bad = path.join(dir, 'bad.yaml');
    await writeFile(bad, 'openapi: 3.0.0\ninfo: {}\npaths: 12\n');
    await expect(readOpenApi(bad)).rejects.toThrow(/invalide/);
  });
  it('refuse Swagger 2.0', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'spec-'));
    const v2 = path.join(dir, 'v2.json');
    await writeFile(v2, JSON.stringify({ swagger: '2.0', info: { title: 't', version: '1' }, paths: {} }));
    await expect(readOpenApi(v2)).rejects.toThrow(/Swagger 2.0/);
  });
});

describe('conversion OpenAPI → plan (US-14)', () => {
  it('convertit les 19 opérations Petstore en un plan valide', async () => {
    const api = await readOpenApi(PETSTORE);
    const { plan, operations, warnings } = convertOpenApi(api, PETSTORE);
    expect(operations).toHaveLength(19);
    expect(() => PlanSchema.parse(plan)).not.toThrow();
    expect(plan.serverName).toBe('swagger-petstore-openapi-3-0-mcp');
    expect(plan.auth).toEqual({ type: 'bearer' });
    expect(plan.envVars.map((e) => e.name)).toEqual(['API_BASE_URL', 'API_TOKEN']);
    expect(plan.envVars[0]?.example).toBe('https://VOTRE-DOMAINE/api/v3');
    expect(warnings.join('\n')).toMatch(/relative/);

    const byName = Object.fromEntries(plan.tools.map((t) => [t.name, t]));
    expect(byName.get_pet_by_id?.params).toEqual([
      { name: 'pet_id', type: 'integer', description: 'ID of pet to return', required: true },
    ]);
    expect(byName.get_pet_by_id?.readOnly).toBe(true);
    expect(byName.find_pets_by_status?.params[0]?.enum).toEqual(['available', 'pending', 'sold']);
    expect(byName.find_pets_by_tags?.params[0]).toMatchObject({ type: 'array', items: 'string' });
    expect(byName.add_pet?.params[0]).toMatchObject({ name: 'body', type: 'object', required: true });
    expect(byName.add_pet?.params[0]?.description).toContain('photoUrls (obligatoire)');
    expect(byName.create_users_with_list_input?.params[0]).toMatchObject({ type: 'array', items: 'object' });
    expect(byName.upload_file?.http?.params.find((p) => p.in === 'body')?.contentType).toBe('application/octet-stream');
    expect(byName.delete_pet?.readOnly).toBe(false);
  });

  it('résout une URL relative quand la spec vient d\'une URL et gère les clés d\'API', () => {
    const api: OpenApiDocument = {
      openapi: '3.1.0',
      info: { title: 'Mon API' },
      servers: [{ url: '/v1' }],
      components: { securitySchemes: { key: { type: 'apiKey', in: 'query', name: 'apikey' } } },
      paths: { '/items': { get: { summary: 'Liste les éléments', parameters: [{ name: 'Authorization', in: 'header' }, { name: 'session', in: 'cookie' }] } } },
    };
    const { plan, warnings } = convertOpenApi(api, 'https://exemple.fr/spec/openapi.json');
    expect(plan.envVars[0]?.example).toBe('https://exemple.fr/v1');
    expect(plan.auth).toEqual({ type: 'apiKey', in: 'query', name: 'apikey' });
    expect(plan.tools[0]?.name).toBe('get_items');
    expect(plan.tools[0]?.params).toEqual([]);
    expect(warnings.join()).toContain('cookie');
  });

  it('restreint le plan aux outils choisis', async () => {
    const { plan } = convertOpenApi(await readOpenApi(PETSTORE), PETSTORE);
    expect(selectTools(plan, ['get_pet_by_id']).tools.map((t) => t.name)).toEqual(['get_pet_by_id']);
  });
});

describe('filtrage par consigne (US-15)', () => {
  it('ne garde que les noms valides renvoyés par le modèle', async () => {
    const { operations } = convertOpenApi(await readOpenApi(PETSTORE), PETSTORE);
    const llm = new FakeLlm({ filter: () => ({ keep: ['get_pet_by_id', 'nexiste_pas'], reason: 'lecture' }) });
    const { keep } = await filterOperations(llm, operations, 'uniquement la lecture');
    expect(keep).toEqual(['get_pet_by_id']);
    expect(llm.requests[0]?.prompt).toContain('GET /pet/{petId}');
  });
});

describe('code des outils HTTP', () => {
  it('génère une implémentation et un test par opération', async () => {
    const { plan } = convertOpenApi(await readOpenApi(PETSTORE), PETSTORE);
    const files = generateHttpToolFiles(plan);
    expect(Object.keys(files)).toHaveLength(38);
    expect(files['src/impl/get_pet_by_id.ts']).toContain('"/pet/{petId}"');
    expect(files['tests/get_pet_by_id.test.ts']).toContain("Bearer test-token");
  });
});
