import type { Plan } from '../plan/schema.js';
import type { FileMap } from '../template/render.js';

export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
  /** Extrait masqué (jamais la valeur complète). */
  excerpt: string;
}

interface Rule {
  name: string;
  pattern: RegExp;
}

/** Motifs de secrets connus. */
const RULES: Rule[] = [
  { name: 'Clé API Anthropic', pattern: /sk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'Clé API OpenAI', pattern: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/ },
  { name: 'Jeton GitHub', pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/ },
  { name: 'Clé d\'accès AWS', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Jeton Slack', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Clé Stripe', pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}\b/ },
  { name: 'Clé Google API', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Clé privée', pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'JWT', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

/** Affectation d'une chaîne longue à un nom évocateur d'un secret : `apiKey = "…"`. */
const ASSIGNMENT = /\b([A-Za-z_]*(?:secret|token|password|passwd|api_?key|apikey|private_?key)[A-Za-z_]*)\b["']?\s*[:=]\s*["'`]([^"'`\s]{16,})["'`]/i;

/** Entropie de Shannon (bits par caractère) : distingue un secret aléatoire d'un texte lisible. */
export function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const c of value) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / value.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function mask(value: string): string {
  if (value.length <= 8) return '****';
  return `${value.slice(0, 4)}…${value.slice(-2)} (${value.length} car.)`;
}

/** Valeurs manifestement factices, tolérées dans les tests et exemples. */
function looksFake(value: string): boolean {
  return /^(?:test|fake|dummy|example|exemple|changeme|xxx|your|votre|<)/i.test(value) || /(?:test|fake|dummy|example)/i.test(value);
}

/**
 * Recherche des secrets dans les fichiers générés (US-08).
 *
 * @param knownSecrets valeurs exactes à ne jamais retrouver (ex. : la clé ANTHROPIC_API_KEY de l'utilisateur)
 */
export function scanForSecrets(files: FileMap, knownSecrets: string[] = []): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const known = knownSecrets.filter((s) => s.length >= 8);
  for (const [file, content] of Object.entries(files)) {
    const lines = content.split(/\r?\n/);
    lines.forEach((text, index) => {
      const line = index + 1;
      for (const secret of known) {
        if (text.includes(secret)) findings.push({ file, line, rule: 'Secret de l\'environnement du générateur', excerpt: mask(secret) });
      }
      for (const rule of RULES) {
        const m = rule.pattern.exec(text);
        if (m && !looksFake(m[0])) findings.push({ file, line, rule: rule.name, excerpt: mask(m[0]) });
      }
      const a = ASSIGNMENT.exec(text);
      if (a?.[2] && !looksFake(a[2]) && entropy(a[2]) >= 3.5 && !/process\.env|requireEnv|optionalEnv/.test(text)) {
        findings.push({ file, line, rule: `Valeur suspecte affectée à « ${a[1]} »`, excerpt: mask(a[2]) });
      }
    });
  }
  return findings;
}

/**
 * Vérifie que chaque variable lue par le code (`process.env.X`, `requireEnv('X')`, `optionalEnv('X')`)
 * est déclarée dans le plan, donc dans `.env.example`.
 */
export function undeclaredEnvVars(files: FileMap, plan: Plan): Array<{ file: string; name: string }> {
  const declared = new Set(plan.envVars.map((e) => e.name));
  // Variables gérées par le template lui-même.
  for (const v of ['PORT', 'HOST', 'API_BASE_URL', 'API_TOKEN', 'API_USERNAME', 'API_PASSWORD']) declared.add(v);
  const out: Array<{ file: string; name: string }> = [];
  const pattern = /process\.env(?:\.([A-Z_][A-Z0-9_]*)|\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\])|(?:requireEnv|optionalEnv)\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g;
  for (const [file, content] of Object.entries(files)) {
    if (!file.startsWith('src/')) continue; // les tests peuvent définir des variables factices
    for (const m of content.matchAll(pattern)) {
      const name = m[1] ?? m[2] ?? m[3];
      if (name && !declared.has(name) && !out.some((o) => o.name === name && o.file === file)) out.push({ file, name });
    }
  }
  return out;
}
