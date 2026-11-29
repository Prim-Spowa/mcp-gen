import type { Param, Plan } from './schema.js';

function paramLabel(p: Param): string {
  const type = p.type === 'array' ? `${p.items ?? 'unknown'}[]` : p.enum ? p.enum.map((e) => `"${e}"`).join(' | ') : p.type;
  return `${p.name}${p.required ? '' : '?'}: ${type}`;
}

/**
 * Met en forme le plan pour le terminal : serveur, outils, paramètres,
 * variables d'environnement et dépendances (texte brut, sans couleurs).
 */
export function formatPlan(plan: Plan): string {
  const lines: string[] = [];
  lines.push(`Serveur : ${plan.serverName}`);
  lines.push(`  ${plan.description}`);
  lines.push('');
  lines.push(`Outils (${plan.tools.length}) :`);
  for (const t of plan.tools) {
    const flags = [t.readOnly ? 'lecture seule' : 'modifie / envoie', t.http ? `${t.http.method} ${t.http.path}` : '']
      .filter(Boolean)
      .join(' · ');
    lines.push(`  • ${t.name}  [${flags}]`);
    lines.push(`      ${t.description}`);
    if (t.params.length > 0) lines.push(`      paramètres : ${t.params.map(paramLabel).join(', ')}`);
    if (t.envVars.length > 0) lines.push(`      variables  : ${t.envVars.join(', ')}`);
  }
  if (plan.envVars.length > 0) {
    lines.push('');
    lines.push('Variables d\'environnement :');
    for (const e of plan.envVars) {
      lines.push(`  • ${e.name}${e.required ? '' : ' (optionnelle)'}${e.secret ? ' 🔒 secret' : ''} — ${e.description}`);
    }
  }
  if (plan.dependencies.length > 0) {
    lines.push('');
    lines.push('Dépendances npm ajoutées :');
    for (const d of plan.dependencies) lines.push(`  • ${d.name}${d.version ? `@${d.version}` : ''} — ${d.reason}`);
  }
  return lines.join('\n');
}
