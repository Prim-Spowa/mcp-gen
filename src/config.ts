import { UserError } from './util/errors.js';

/** Modèle Claude utilisé par défaut (surchargeable via MCP_GEN_MODEL ou --model). */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';

/** Nombre maximal de tentatives de correction automatique après un échec de validation. */
export const MAX_REPAIR_ATTEMPTS = 3;

/** Au-delà de ce nombre d'opérations OpenAPI, l'utilisateur est averti et peut filtrer. */
export const OPENAPI_WARNING_THRESHOLD = 30;

/** Version du SDK MCP figée dans les projets générés. */
export const MCP_SDK_VERSION = '1.32.2';

export interface GeneratorConfig {
  apiKey: string;
  model: string;
}

/**
 * Lit la configuration depuis l'environnement.
 * La clé n'est jamais journalisée : seule sa présence est vérifiée.
 *
 * @throws UserError si ANTHROPIC_API_KEY est absente.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, modelOverride?: string): GeneratorConfig {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new UserError(
      [
        'La variable d\'environnement ANTHROPIC_API_KEY n\'est pas définie.',
        'Créez une clé sur https://console.anthropic.com puis :',
        '  macOS / Linux : export ANTHROPIC_API_KEY="votre-clé"',
        '  Windows (PowerShell) : $env:ANTHROPIC_API_KEY="votre-clé"',
      ].join('\n'),
    );
  }
  return { apiKey, model: modelOverride?.trim() || env.MCP_GEN_MODEL?.trim() || DEFAULT_MODEL };
}
