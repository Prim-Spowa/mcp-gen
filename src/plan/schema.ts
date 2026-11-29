import { z } from 'zod';

/**
 * Le **plan** décrit le MCP à générer : outils, paramètres, variables d'environnement,
 * dépendances npm. Il est produit par le LLM (texte libre) ou de façon déterministe
 * (OpenAPI), affiché à l'utilisateur, puis sert d'unique source pour le template.
 */

export const PARAM_TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object'] as const;
export const ITEM_TYPES = ['string', 'number', 'integer', 'boolean', 'object'] as const;

export const ParamSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/, 'snake_case, commence par une lettre')
    .describe('Parameter name in snake_case'),
  type: z.enum(PARAM_TYPES),
  items: z.enum(ITEM_TYPES).optional().describe('Item type, only when type is "array"'),
  enum: z.array(z.string()).optional().describe('Allowed values, only for string parameters'),
  description: z.string().min(1).describe('What the parameter means, for the AI client'),
  required: z.boolean(),
});
export type Param = z.infer<typeof ParamSchema>;

export const EnvVarSchema = z.object({
  name: z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'SCREAMING_SNAKE_CASE'),
  description: z.string().min(1),
  secret: z.boolean().describe('true for tokens, passwords, API keys'),
  required: z.boolean(),
  example: z.string().optional().describe('Example value, NEVER a real secret'),
});
export type EnvVar = z.infer<typeof EnvVarSchema>;

export const DependencySchema = z.object({
  name: z
    .string()
    .regex(/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/, 'nom de paquet npm valide'),
  version: z
    .string()
    .regex(/^[\^~]?\d+(\.\d+){0,2}$/)
    .optional()
    .describe('Semver range like ^1.2.3; omit to use the latest version'),
  reason: z.string().min(1),
});
export type Dependency = z.infer<typeof DependencySchema>;

/** Liaison HTTP d'un outil issu d'une opération OpenAPI (absente pour les outils « texte libre »). */
export const HttpBindingSchema = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  path: z.string(),
  params: z.array(
    z.object({
      name: z.string(),
      original: z.string(),
      in: z.enum(['path', 'query', 'header', 'body']),
      /** Type de contenu du corps, s'il n'est pas JSON (ex. application/octet-stream). */
      contentType: z.string().optional(),
    }),
  ),
});
export type HttpBinding = z.infer<typeof HttpBindingSchema>;

export const ToolSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/, 'snake_case, 64 caractères max')
    .describe('Tool name in snake_case, verb first (e.g. list_files)'),
  description: z.string().min(10).describe('Clear description for the AI client: what it does, when to use it'),
  params: z.array(ParamSchema),
  readOnly: z.boolean().describe('true if the tool never modifies anything'),
  envVars: z.array(z.string()).describe('Names of the environment variables this tool reads'),
  dataHandled: z
    .string()
    .min(1)
    .describe('Data read or sent by the tool and its destination (privacy / GDPR note)'),
  http: HttpBindingSchema.optional(),
});
export type Tool = z.infer<typeof ToolSchema>;

/** Authentification de l'API cible (OpenAPI uniquement). */
export const AuthSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({ type: z.literal('bearer') }),
  z.object({ type: z.literal('apiKey'), in: z.enum(['header', 'query']), name: z.string() }),
  z.object({ type: z.literal('basic') }),
]);
export type Auth = z.infer<typeof AuthSchema>;

const PlanBaseSchema = z.object({
  serverName: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, 'kebab-case')
    .describe('Server name in kebab-case'),
  description: z.string().min(10).describe('One-paragraph description of the MCP server'),
  tools: z.array(ToolSchema).min(1),
  envVars: z.array(EnvVarSchema),
  dependencies: z.array(DependencySchema).describe('Extra npm runtime dependencies (keep minimal; prefer Node built-ins)'),
  auth: AuthSchema.optional(),
});

/** Vérifications de cohérence qui ne s'expriment pas dans un simple schéma. */
function checkCoherence(plan: z.infer<typeof PlanBaseSchema>, ctx: z.RefinementCtx): void {
  const toolNames = new Set<string>();
  for (const [i, tool] of plan.tools.entries()) {
    if (toolNames.has(tool.name)) {
      ctx.addIssue({ code: 'custom', path: ['tools', i, 'name'], message: `Nom d'outil en double : ${tool.name}` });
    }
    toolNames.add(tool.name);
    const paramNames = new Set<string>();
    for (const [j, p] of tool.params.entries()) {
      if (paramNames.has(p.name)) {
        ctx.addIssue({ code: 'custom', path: ['tools', i, 'params', j], message: `Paramètre en double : ${p.name}` });
      }
      paramNames.add(p.name);
    }
    for (const v of tool.envVars) {
      if (!plan.envVars.some((e) => e.name === v)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tools', i, 'envVars'],
          message: `Variable ${v} utilisée par ${tool.name} mais non déclarée dans envVars`,
        });
      }
    }
  }
  const envNames = new Set<string>();
  for (const [i, e] of plan.envVars.entries()) {
    if (envNames.has(e.name)) ctx.addIssue({ code: 'custom', path: ['envVars', i], message: `Variable en double : ${e.name}` });
    envNames.add(e.name);
  }
}

/** Schéma complet du plan (avec contrôles de cohérence). */
export const PlanSchema = PlanBaseSchema.superRefine(checkCoherence);
export type Plan = z.infer<typeof PlanSchema>;

/**
 * Variante demandée au LLM pour un besoin en texte libre : ni liaison HTTP ni `auth`,
 * qui ne concernent que les specs OpenAPI.
 */
export const LlmPlanSchema = PlanBaseSchema.omit({ auth: true })
  .extend({ tools: z.array(ToolSchema.omit({ http: true })).min(1) })
  .superRefine((p, ctx) => checkCoherence(p, ctx));
