import { z } from 'zod';
import type { LlmClient } from '../llm/types.js';
import type { Plan, Tool } from '../plan/schema.js';
import { implPath, testPath, type FileMap } from '../template/render.js';
import { CODE_RULES, EXAMPLE } from './prompts.js';

/** Fichiers produits par le LLM pour un outil : seuls ces deux chemins lui sont ouverts. */
export const ToolFilesSchema = z.object({
  tool: z.string().describe('Tool name, exactly as in the plan'),
  impl: z.string().min(1).describe('Full content of src/impl/<tool>.ts'),
  test: z.string().min(1).describe('Full content of tests/<tool>.test.ts'),
});
export type ToolFiles = z.infer<typeof ToolFilesSchema>;

const CodegenResponseSchema = z.object({ files: z.array(ToolFilesSchema).min(1) });

const SYSTEM = `You are a senior TypeScript engineer implementing the tools of an MCP server generated from a plan.
${CODE_RULES}
Write production-quality, readable code with short JSDoc comments.`;

/** Nombre maximal d'outils traités dans un même appel au modèle. */
const BATCH_SIZE = 5;

/**
 * Convertit la réponse du modèle en fichiers, en ignorant tout outil hors plan
 * ou hors du lot demandé (le modèle ne peut écrire nulle part ailleurs).
 */
export function toolFilesToMap(files: ToolFiles[], allowed: readonly Tool[]): FileMap {
  const map: FileMap = {};
  for (const f of files) {
    const tool = allowed.find((t) => t.name === f.tool);
    if (!tool) continue;
    map[implPath(tool)] = f.impl.endsWith('\n') ? f.impl : `${f.impl}\n`;
    map[testPath(tool)] = f.test.endsWith('\n') ? f.test : `${f.test}\n`;
  }
  return map;
}

function planContext(plan: Plan, skeleton: FileMap): string {
  return [
    'Plan (JSON):',
    JSON.stringify(plan, null, 2),
    '',
    'Generated contract files (read-only):',
    '--- src/lib/types.ts',
    skeleton['src/lib/types.ts'] ?? '',
    '--- src/lib/env.ts',
    skeleton['src/lib/env.ts'] ?? '',
  ].join('\n');
}

/**
 * Fait écrire au LLM l'implémentation et les tests de chaque outil « texte libre »,
 * par lots de 5 outils au plus.
 *
 * @param skeleton fichiers du squelette déjà rendus (pour donner les schémas au modèle)
 */
export async function generateToolCode(llm: LlmClient, plan: Plan, skeleton: FileMap): Promise<FileMap> {
  const result: FileMap = {};
  const tools = plan.tools.filter((t) => !t.http);
  for (let i = 0; i < tools.length; i += BATCH_SIZE) {
    const batch = tools.slice(i, i + BATCH_SIZE);
    const schemas = batch.map((t) => `--- src/schemas/${t.name}.ts\n${skeleton[`src/schemas/${t.name}.ts`] ?? ''}`).join('\n');
    const response = await llm.generateStructured({
      purpose: 'codegen',
      system: SYSTEM,
      prompt: [
        planContext(plan, skeleton),
        '',
        'Parameter schemas of the tools to implement (read-only):',
        schemas,
        '',
        EXAMPLE,
        '',
        `Implement these tools now: ${batch.map((t) => t.name).join(', ')}. Return one entry per tool.`,
      ].join('\n'),
      schema: CodegenResponseSchema,
      toolName: 'submit_tool_files',
      toolDescription: 'Submit the implementation and the tests of each requested tool.',
      maxTokens: 16_000,
    });
    // Un outil oublié par le modèle n'est pas une erreur ici : l'étape « contrat » de la
    // validation le signalera et la boucle de réparation demandera de l'écrire.
    Object.assign(result, toolFilesToMap(response.files, batch));
  }
  return result;
}
