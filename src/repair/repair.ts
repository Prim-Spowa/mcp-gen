import { z } from 'zod';
import { CODE_RULES } from '../codegen/prompts.js';
import { ToolFilesSchema, toolFilesToMap } from '../codegen/codegen.js';
import type { LlmClient } from '../llm/types.js';
import type { Plan } from '../plan/schema.js';
import { implPath, testPath, type FileMap } from '../template/render.js';
import { STEP_LABELS, type StepResult } from '../validate/validate.js';

const RepairResponseSchema = z.object({
  diagnosis: z.string().min(1).describe('Short explanation of the root cause'),
  files: z
    .array(ToolFilesSchema)
    .min(1)
    .describe('Corrected files: complete content of BOTH impl and test for each tool you change'),
});

const SYSTEM = `You are a senior TypeScript engineer fixing a generated MCP server that failed validation.
${CODE_RULES}
Fix the root cause with minimal, correct changes. Never weaken or delete a test just to make it pass,
unless the test itself is wrong with respect to the tool description. Never change the tool's parameters (they come from the plan).`;

/**
 * Demande au LLM de corriger les fichiers des outils après un échec de validation.
 * Seuls `src/impl/<outil>.ts` et `tests/<outil>.test.ts` des outils « texte libre »
 * peuvent être modifiés ; toute autre proposition est ignorée.
 *
 * @param current contenu actuel du projet (au moins les fichiers des outils et leurs schémas)
 * @returns fichiers à réécrire
 */
export async function repairToolCode(
  llm: LlmClient,
  plan: Plan,
  current: FileMap,
  failure: StepResult,
  attempt: number,
): Promise<{ files: FileMap; diagnosis: string }> {
  const editable = plan.tools.filter((t) => !t.http);
  const sections: string[] = [];
  for (const t of editable) {
    sections.push(`--- src/schemas/${t.name}.ts (read-only)\n${current[`src/schemas/${t.name}.ts`] ?? '(missing)'}`);
    sections.push(`--- ${implPath(t)}\n${current[implPath(t)] ?? '(missing — you must write it)'}`);
    sections.push(`--- ${testPath(t)}\n${current[testPath(t)] ?? '(missing — you must write it)'}`);
  }
  const response = await llm.generateStructured({
    purpose: 'repair',
    system: SYSTEM,
    prompt: [
      'Plan (JSON):',
      JSON.stringify(plan, null, 2),
      '',
      '--- src/lib/types.ts (read-only)',
      current['src/lib/types.ts'] ?? '',
      '--- src/lib/env.ts (read-only)',
      current['src/lib/env.ts'] ?? '',
      '',
      'Current tool files:',
      ...sections,
      '',
      `Validation failed at step "${failure.step}" (${STEP_LABELS[failure.step]}), repair attempt ${attempt}.`,
      'Errors:',
      '"""',
      failure.details || '(no output)',
      '"""',
      '',
      'Return the corrected files.',
    ].join('\n'),
    schema: RepairResponseSchema,
    toolName: 'submit_fix',
    toolDescription: 'Submit the diagnosis and the corrected tool files.',
    maxTokens: 16_000,
  });
  return { files: toolFilesToMap(response.files, editable), diagnosis: response.diagnosis };
}
