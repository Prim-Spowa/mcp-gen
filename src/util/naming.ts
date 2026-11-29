/**
 * Utilitaires de nommage : slug de projet (kebab-case), noms d'outils (snake_case),
 * noms de variables d'environnement (SCREAMING_SNAKE_CASE).
 */

const STOP_WORDS = new Set([
  // français
  'un', 'une', 'le', 'la', 'les', 'de', 'des', 'du', 'd', 'l', 'qui', 'que', 'et', 'ou', 'a', 'à',
  'au', 'aux', 'pour', 'dans', 'en', 'sur', 'avec', 'mon', 'ma', 'mes', 'son', 'sa', 'ses', 'ce',
  'cette', 'ces', 'donne', 'donné', 'donnee', 'donnée', 'mcp', 'serveur', 'permet', 'permettant',
  'je', 'veux', 'voudrais',
  // anglais
  'the', 'an', 'of', 'to', 'for', 'and', 'or', 'that', 'which', 'with', 'in', 'on', 'my', 'server',
  'given', 'i', 'want',
]);

/** Retire les accents et met en minuscules. */
function normalize(input: string): string {
  return input.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Découpe en mots alphanumériques. */
function words(input: string): string[] {
  return normalize(input)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Dérive un nom de projet en kebab-case depuis une description libre.
 * Les mots vides sont retirés, 5 mots au plus, 40 caractères au plus.
 */
export function slugFromDescription(description: string): string {
  const significant = words(description).filter((w) => !STOP_WORDS.has(w));
  const base = (significant.length > 0 ? significant : words(description)).slice(0, 5).join('-');
  const slug = base.slice(0, 40).replace(/-+$/g, '');
  return slug ? `${slug}-mcp` : 'mon-mcp';
}

/** Convertit un texte lisible (titre, nom) en kebab-case, sans découper le camelCase (« OpenAPI » → « openapi »). */
export function toKebab(input: string): string {
  const s = words(input).join('-').slice(0, 60);
  return s.replace(/-+$/g, '') || 'mon-mcp';
}

/** Convertit en snake_case, utilisable comme nom d'outil MCP (64 caractères max). */
export function toSnake(input: string): string {
  const spaced = input.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  let s = words(spaced).join('_');
  if (!s) s = 'tool';
  if (/^[0-9]/.test(s)) s = `t_${s}`;
  return s.slice(0, 64).replace(/_+$/g, '');
}

/** Convertit en nom de variable d'environnement. */
export function toEnvName(input: string): string {
  return toSnake(input).toUpperCase();
}

/** Garantit l'unicité d'un nom en ajoutant un suffixe numérique si besoin. */
export function uniqueName(name: string, taken: Set<string>, maxLength = 64): string {
  let candidate = name.slice(0, maxLength);
  let i = 2;
  while (taken.has(candidate)) {
    const suffix = `_${i++}`;
    candidate = name.slice(0, maxLength - suffix.length) + suffix;
  }
  taken.add(candidate);
  return candidate;
}
