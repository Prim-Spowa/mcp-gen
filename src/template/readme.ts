import type { Param, Plan } from '../plan/schema.js';
import { DEFAULT_HTTP_PORT, type ConfigSnippets, type Transport } from './snippets.js';

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function paramType(p: Param): string {
  if (p.type === 'array') return `${p.items ?? 'string'}[]`;
  if (p.enum) return p.enum.map((e) => `\`${e}\``).join(' \\| ');
  return p.type;
}

/**
 * README du MCP généré : rôle, outils, variables, lancement, branchement,
 * section « Données traitées » (US-10) et notes de sécurité.
 */
export function renderReadme(plan: Plan, transport: Transport, snippets: ConfigSnippets): string {
  const out: string[] = [];
  out.push(`# ${plan.serverName}`, '', plan.description, '');
  out.push(`> Serveur MCP généré par **mcp-gen** — TypeScript, transport **${transport}**.`, '');

  out.push('## Outils', '');
  for (const t of plan.tools) {
    out.push(`### \`${t.name}\`${t.readOnly ? ' · lecture seule' : ''}`, '', t.description, '');
    if (t.http) out.push(`Appel API : \`${t.http.method} ${t.http.path}\``, '');
    if (t.params.length === 0) {
      out.push('_Aucun paramètre._', '');
    } else {
      out.push('| Paramètre | Type | Obligatoire | Description |', '|---|---|---|---|');
      for (const p of t.params) {
        out.push(`| \`${p.name}\` | ${paramType(p)} | ${p.required ? 'oui' : 'non'} | ${cell(p.description)} |`);
      }
      out.push('');
    }
  }

  out.push("## Variables d'environnement", '');
  if (plan.envVars.length === 0) {
    out.push('Aucune variable nécessaire.', '');
  } else {
    out.push('| Variable | Obligatoire | Secret | Description |', '|---|---|---|---|');
    for (const e of plan.envVars) {
      out.push(`| \`${e.name}\` | ${e.required ? 'oui' : 'non'} | ${e.secret ? 'oui' : 'non'} | ${cell(e.description)} |`);
    }
    out.push('', 'Un modèle est fourni dans `.env.example`. Ne versionnez jamais vos vraies valeurs.', '');
  }
  if (transport === 'http') {
    out.push(`Le serveur HTTP lit aussi \`PORT\` (défaut ${DEFAULT_HTTP_PORT}) et \`HOST\` (défaut \`127.0.0.1\`).`, '');
  }

  out.push('## Installation et lancement', '', '```bash', 'npm install', 'npm run build', 'npm test', 'npm start', '```', '');
  if (transport === 'http') {
    out.push(`Le serveur écoute sur \`http://127.0.0.1:${DEFAULT_HTTP_PORT}/mcp\`.`, '');
  }

  out.push('## Branchement', '', '### Claude Desktop', '');
  out.push('Ajoutez ceci dans `claude_desktop_config.json` (menu Réglages → Développeur → Modifier la configuration), puis redémarrez Claude Desktop :', '');
  out.push('```json', JSON.stringify(snippets.claudeDesktop, null, 2), '```', '');
  if (transport === 'http') {
    out.push('Le serveur doit être lancé (`npm start`) ; le pont `mcp-remote` le relaie à Claude Desktop.', '');
  }
  out.push('### Claude Code', '', '```bash', snippets.claudeCode, '```', '');
  out.push('Les mêmes snippets sont disponibles dans `mcp-config.json`.', '');

  out.push('## Données traitées', '');
  out.push(
    "Cette section aide à évaluer les enjeux de confidentialité (RGPD) avant d'utiliser le serveur avec des données clients.",
    '',
  );
  out.push('| Outil | Données lues ou envoyées, et destination |', '|---|---|');
  for (const t of plan.tools) out.push(`| \`${t.name}\` | ${cell(t.dataHandled)} |`);
  out.push(
    '',
    "Les résultats des outils sont transmis au client MCP (par exemple Claude), donc au fournisseur du modèle d'IA utilisé par ce client.",
    '',
  );

  out.push('## Sécurité', '');
  out.push('- Les secrets sont lus dans les variables d\'environnement, jamais écrits dans le code.');
  if (transport === 'http') {
    out.push('- Le serveur HTTP n\'a pas d\'authentification : il écoute sur `127.0.0.1` par défaut. Ne l\'exposez pas sur un réseau sans ajouter une authentification.');
  }
  const writers = plan.tools.filter((t) => !t.readOnly).map((t) => `\`${t.name}\``);
  if (writers.length > 0) out.push(`- Outils qui modifient ou envoient des données : ${writers.join(', ')}.`);
  out.push('');

  out.push('## Structure', '', '```');
  out.push('src/index.ts        point d\'entrée (transport)');
  out.push('src/server.ts       enregistrement des outils');
  out.push('src/schemas/*.ts    paramètres de chaque outil (générés depuis le plan)');
  out.push('src/impl/*.ts       logique de chaque outil');
  out.push('tests/*.test.ts     tests unitaires (Vitest)');
  out.push('```', '');
  return out.join('\n');
}
