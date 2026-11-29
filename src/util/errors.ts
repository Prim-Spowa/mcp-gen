/**
 * Erreurs « utilisateur » : problème de configuration ou d'entrée que l'utilisateur
 * peut corriger lui-même. La CLI les affiche sans pile d'appel et sort avec le code 1.
 */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

/** Codes de sortie de la CLI. */
export const ExitCode = {
  Success: 0,
  UserError: 1,
  ValidationFailed: 2,
  Aborted: 3,
  Unexpected: 10,
} as const;

/** Extrait un message lisible de n'importe quelle valeur levée. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
