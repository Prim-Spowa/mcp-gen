/**
 * Contrat commun à tous les outils du serveur (fichier issu du template mcp-gen).
 * Ne pas modifier : `src/server.ts` et `src/tools/index.ts` en dépendent.
 */
import type { z } from 'zod';

/**
 * Valeur renvoyée par un outil.
 * - une chaîne est transmise telle quelle au client MCP ;
 * - toute autre valeur est sérialisée en JSON indenté.
 */
export type ToolResult = string | number | boolean | null | Record<string, unknown> | unknown[];

/** Type des arguments déduit d'un schéma de paramètres Zod. */
export type ArgsOf<S extends z.ZodRawShape> = z.infer<z.ZodObject<S>>;

/** Définition complète d'un outil, telle qu'enregistrée par le serveur. */
export interface ToolDefinition {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: z.ZodRawShape;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chaque outil a son propre type d'arguments
  run: (args: any) => Promise<ToolResult>;
}
