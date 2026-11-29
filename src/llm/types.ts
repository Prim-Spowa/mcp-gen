import type { z } from 'zod';

/** Requête de génération structurée : le modèle doit renvoyer un objet conforme à `schema`. */
export interface StructuredRequest<T> {
  /** Identifiant court de l'usage (journalisation, FakeLlm). Ex. : "plan", "codegen", "repair". */
  purpose: string;
  system: string;
  prompt: string;
  /** Schéma Zod de la réponse attendue. Il est converti en JSON Schema pour l'outil forcé. */
  schema: z.ZodType<T>;
  /** Nom de l'outil « de réponse » imposé au modèle. */
  toolName: string;
  toolDescription: string;
  maxTokens?: number;
}

/** Compteur cumulé de tokens consommés. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  calls: number;
}

/**
 * Abstraction du modèle d'IA. Le reste du générateur ne dépend que de cette interface,
 * ce qui permet de tester tout le pipeline avec `FakeLlm`, sans réseau ni clé.
 */
export interface LlmClient {
  generateStructured<T>(request: StructuredRequest<T>): Promise<T>;
  readonly usage: TokenUsage;
}

export function emptyUsage(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0, calls: 0 };
}
