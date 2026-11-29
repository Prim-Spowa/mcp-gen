import type { TokenUsage } from '../llm/types.js';
import type { Plan } from '../plan/schema.js';
import type { ConfigSnippets, Transport } from '../template/snippets.js';
import { STEP_LABELS, type ValidationResult } from '../validate/validate.js';

export interface GenerationOutcome {
  plan: Plan;
  projectDir: string;
  transport: Transport;
  validation: ValidationResult;
  /** Nombre de tentatives de correction effectuées (0 si la première validation a réussi). */
  repairAttempts: number;
  /** Diagnostics successifs renvoyés par le modèle lors des corrections. */
  diagnoses: string[];
  durationMs: number;
  usage: TokenUsage;
  snippets: ConfigSnippets;
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/** Résumé de fin de génération affiché dans le terminal (US-19). */
export function formatSummary(o: GenerationOutcome): string {
  const lines: string[] = [];
  const ok = o.validation.ok;
  lines.push(ok ? '✅ MCP VALIDÉ' : '❌ MCP NON VALIDÉ');
  lines.push('');
  lines.push(`Projet      : ${o.projectDir}`);
  lines.push(`Transport   : ${o.transport}`);
  lines.push(`Outils (${o.plan.tools.length}) : ${o.plan.tools.map((t) => t.name).join(', ')}`);
  lines.push(
    `Validation  : ${o.validation.steps.map((s) => `${s.ok ? '✔' : '✘'} ${STEP_LABELS[s.step]}`).join(' · ')}`,
  );
  lines.push(`Corrections : ${o.repairAttempts}`);
  lines.push(`Durée       : ${formatDuration(o.durationMs)}`);
  lines.push(
    `Tokens      : ${o.usage.inputTokens.toLocaleString('fr-FR')} en entrée · ${o.usage.outputTokens.toLocaleString('fr-FR')} en sortie (${o.usage.calls} appel${o.usage.calls > 1 ? 's' : ''})`,
  );
  if (ok) {
    lines.push('');
    lines.push('Claude Desktop (claude_desktop_config.json) :');
    lines.push(JSON.stringify(o.snippets.claudeDesktop, null, 2));
    lines.push('');
    lines.push('Claude Code :');
    lines.push(`  ${o.snippets.claudeCode}`);
    if (o.plan.envVars.length > 0) {
      lines.push('');
      lines.push(`⚠ Renseignez les variables : ${o.plan.envVars.map((e) => e.name).join(', ')} (voir .env.example).`);
    }
  } else if (o.validation.failed) {
    lines.push('');
    lines.push(`Étape en échec : ${STEP_LABELS[o.validation.failed.step]}`);
    lines.push('Détail complet : GENERATION-REPORT.md');
  }
  return lines.join('\n');
}

/** Rapport d'échec écrit dans le projet (US-13). */
export function renderFailureReport(o: GenerationOutcome): string {
  const failed = o.validation.failed;
  const out: string[] = [];
  out.push(`# Rapport de génération — ${o.plan.serverName}`, '');
  out.push('**Statut : NON VALIDÉ.** Le projet est conservé pour correction manuelle.', '');
  out.push(`- Tentatives de correction automatique : ${o.repairAttempts}`);
  out.push(`- Durée : ${formatDuration(o.durationMs)}`);
  out.push(`- Étape en échec : ${failed ? STEP_LABELS[failed.step] : 'inconnue'}`, '');
  out.push('## Étapes', '');
  for (const s of o.validation.steps) out.push(`- ${s.ok ? '✔' : '✘'} ${STEP_LABELS[s.step]} (${formatDuration(s.durationMs)})`);
  out.push('');
  if (failed) out.push('## Erreurs', '', '```', failed.details || '(aucune sortie)', '```', '');
  if (o.diagnoses.length > 0) {
    out.push('## Diagnostics des tentatives de correction', '');
    o.diagnoses.forEach((d, i) => out.push(`${i + 1}. ${d}`));
    out.push('');
  }
  out.push('## Pistes', '');
  out.push('- Corrigez `src/impl/<outil>.ts` ou `tests/<outil>.test.ts`, puis lancez `npm run build && npm test`.');
  out.push('- Ou relancez `mcp-gen` avec une description plus précise du besoin (`--force` pour écraser ce dossier).');
  out.push('');
  return out.join('\n');
}
