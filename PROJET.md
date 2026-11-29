# PROJET — Générateur de serveurs MCP

- **Nom** : mcp-gen (dossier `mcp-generator`)
- **Étape en cours** : ✅ Livré (2026-11-29)
- **Date de lancement** : 2026-11-29

## Demande initiale
« Mets en place un projet permettant de générer des MCP selon le besoin. »

## Décisions validées
- Génération hybride : squelette déterministe + Claude (API) pour la logique des outils.
- Serveurs MCP générés en TypeScript (SDK officiel 1.32.2).
- Entrées : texte libre + spec OpenAPI. Forme du générateur : CLI.
- Synthèse du besoin `docs/01-besoin.md` validée (hypothèses incluses) le 2026-11-29.
- Cahier des charges validé le 2026-11-29 : confirmation du plan + `--yes` ; macOS/Linux prioritaires, Windows best effort ; section « Données traitées » dans le README généré ; avertissement au-delà de 30 opérations OpenAPI.
- User stories validées le 2026-11-29 : MVP = lot 1 (Must) + lot 2 (Should) ; hors MVP : US-02 (Could), US-20 à US-24.
- Stack validée le 2026-11-29 : TypeScript / Node 22, commander, @clack/prompts, zod, @anthropic-ai/sdk, SDK MCP, swagger-parser, vitest.
- OpenAPI : code des outils par template (IA uniquement pour le filtrage). Modèle par défaut `claude-sonnet-5-5`.

## Avancement du développement
| Story | État |
|---|---|
| ST-01 CLI + config | ✅ |
| ST-02 Abstraction IA (Anthropic + FakeLlm) | ✅ |
| ST-03 Template + rendu | ✅ |
| ST-07 Validation (secrets, install, contrat, build, tests, listTools) | ✅ |
| ST-04 Planificateur + confirmation | ✅ |
| ST-05 Code des outils (lots de 5) | ✅ |
| ST-06 Contrôle des secrets | ✅ |
| ST-08 Réparation (3 tentatives) + rapport | ✅ |
| ST-09 README généré | ✅ |
| ST-10 Données traitées | ✅ |
| ST-13 --yes, test par outil, résumé + tokens | ✅ |
| ST-11 OpenAPI (conversion, filtre, seuil 30, erreurs) | ✅ |
| ST-12 Transport HTTP | ✅ |

Tests : 53/53 verts (46 unitaires + 7 de bout en bout).

## Écarts et décisions de développement
- Le schéma des paramètres de chaque outil est généré de façon déterministe (`src/schemas/<outil>.ts`). Le LLM n'écrit que `src/impl/<outil>.ts` et `tests/<outil>.test.ts`, ce qui est plus strict que prévu.
- Étape de validation supplémentaire « secrets et variables » en tête : un secret ou une variable non déclarée déclenche aussi la correction automatique.
- Un échec à l'installation (`npm install`) n'est pas corrigé par l'IA, car il vient des dépendances du plan.
- `--out` désigne le dossier du projet lui-même (défaut : `./<nom>`).

## Hypothèses restantes
- Le comportement avec le vrai modèle n'a pas pu être testé ici (pas d'accès à l'API Anthropic). Jeu d'essai des 10 besoins à lancer par Ali (critère « 8/10 »).

- MVP validé par Ali le 2026-11-29 ; documentation `docs/06-documentation.md` et README finalisés.

## Prochaines actions
1. Lancer le jeu d'essai des 10 besoins avec une vraie clé (critère 8/10) et ajuster les prompts si besoin.
2. Tester le branchement réel dans Claude Desktop / Claude Code.
3. Évolutions : US-20 (modification incrémentale), isolation de la validation, auth du transport HTTP.
