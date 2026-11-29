/**
 * Lecture des variables d'environnement (fichier issu du template mcp-gen).
 * Les variables sont lues au moment de l'appel d'un outil, jamais au chargement du module :
 * le serveur démarre donc même si une variable manque, et l'erreur est explicite.
 */

/** Renvoie la valeur de la variable, ou lève une erreur claire si elle est absente ou vide. */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(
      `Variable d'environnement ${name} manquante : définissez-la dans la configuration du client MCP (voir README).`,
    );
  }
  return value;
}

/** Renvoie la valeur de la variable, ou `fallback` si elle est absente ou vide. */
export function optionalEnv(name: string, fallback: string): string;
export function optionalEnv(name: string): string | undefined;
export function optionalEnv(name: string, fallback?: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value;
}
