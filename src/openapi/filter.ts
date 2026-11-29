import { z } from 'zod';
import type { LlmClient } from '../llm/types.js';
import type { ConvertedOperation } from './convert.js';

const FilterResponseSchema = z.object({
  keep: z.array(z.string()).describe('Names of the tools to keep, exactly as given'),
  reason: z.string().describe('One sentence explaining the selection'),
});

/**
 * Sélectionne les opérations à exposer selon une consigne en texte libre (US-15).
 * Seul ce choix est confié au modèle : la conversion elle-même reste déterministe.
 *
 * @returns noms des outils retenus (sous-ensemble des opérations fournies)
 */
export async function filterOperations(
  llm: LlmClient,
  operations: ConvertedOperation[],
  instruction: string,
): Promise<{ keep: string[]; reason: string }> {
  const list = operations.map((o) => `- ${o.tool.name}: ${o.method} ${o.path} — ${o.summary}`).join('\n');
  const response = await llm.generateStructured({
    purpose: 'filter',
    system:
      'You select which REST API operations an MCP server should expose, strictly following the user instruction. ' +
      'Read-only operations are GET/HEAD/OPTIONS. Return only names from the list.',
    prompt: `Operations:\n${list}\n\nInstruction:\n"""\n${instruction}\n"""`,
    schema: FilterResponseSchema,
    toolName: 'submit_selection',
    toolDescription: 'Submit the names of the operations to keep.',
    maxTokens: 4_000,
  });
  const valid = new Set(operations.map((o) => o.tool.name));
  return { keep: response.keep.filter((n) => valid.has(n)), reason: response.reason };
}
