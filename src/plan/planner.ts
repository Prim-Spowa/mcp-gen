import type { LlmClient } from '../llm/types.js';
import { LlmPlanSchema, type Plan } from './schema.js';

const SYSTEM = `You are a senior engineer who designs Model Context Protocol (MCP) servers in TypeScript.
Given a user's need, you design the list of tools the MCP server must expose.

Rules:
- Tool names: snake_case, verb first (list_files, get_weather), at most 64 chars, unique.
- Each tool does ONE thing. Prefer 1 to 6 tools; never invent features the user did not ask for.
- Descriptions are read by an AI assistant: say precisely what the tool does, what it returns, and when to use it.
- Parameters are typed and documented. Mark a parameter required only if the tool cannot work without it.
- Anything that varies per installation (base directories, API URLs, tokens, credentials) is an environment variable,
  declared once in envVars and referenced by name in each tool's envVars. Secrets have secret=true and NO real value in "example".
- Set readOnly=true when the tool never writes, deletes or sends anything.
- dataHandled: state concretely which data the tool reads or sends and where (local disk, a given remote API...).
- Dependencies: prefer Node.js built-ins (fs, path, crypto, fetch). Add an npm dependency only when clearly needed
  (e.g. parsing PDF), and explain why.
- serverName: kebab-case, short, ends with "-mcp".
- Write descriptions in the same language as the user's request.`;

/**
 * Conçoit le plan des outils à partir d'un besoin en texte libre.
 *
 * @param description besoin exprimé par l'utilisateur
 * @param serverName nom de projet imposé (option --name ou dérivé de la description)
 */
export async function planFromDescription(llm: LlmClient, description: string, serverName: string): Promise<Plan> {
  const plan = await llm.generateStructured({
    purpose: 'plan',
    system: SYSTEM,
    prompt: `User need:\n"""\n${description}\n"""\n\nUse serverName "${serverName}". Design the MCP server plan.`,
    schema: LlmPlanSchema,
    toolName: 'submit_plan',
    toolDescription: 'Submit the complete MCP server plan.',
    maxTokens: 8_000,
  });
  // Le nom choisi par l'utilisateur (ou dérivé) prime toujours sur celui du modèle.
  return { ...plan, serverName };
}
