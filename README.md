# mcp-gen

Générateur de serveurs **MCP** (Model Context Protocol) en TypeScript, prêts à brancher sur Claude Desktop ou Claude Code.

- `mcp-gen new "<besoin>"` : décrivez votre besoin en langage naturel. Claude conçoit les outils, vous validez le plan, puis Claude écrit le code et les tests.
- `mcp-gen from-openapi <spec>` : chaque opération d'une spec OpenAPI 3 devient un outil MCP. La conversion est déterministe et n'utilise pas l'IA, sauf pour un filtrage par consigne.

Chaque MCP généré est **validé automatiquement** : secrets, installation, compilation, tests, démarrage et liste des outils. En cas d'échec, Claude tente jusqu'à 3 corrections.

## Prérequis

- Node.js 20 ou plus récent (22 LTS recommandé) et npm
- Une clé API Anthropic pour `new` et pour `from-openapi --instruction`

```bash
export ANTHROPIC_API_KEY="votre-clé"          # macOS / Linux
$env:ANTHROPIC_API_KEY="votre-clé"            # Windows PowerShell
```

## Installation

```bash
npm install
npm run build
npm link          # rend la commande « mcp-gen » disponible partout (optionnel)
```

Sans `npm link`, utilisez `node dist/cli.js …`. En développement, utilisez `npm run dev -- …`.

## Utilisation

```bash
# Depuis un besoin en texte libre
mcp-gen new "un MCP qui liste et lit les fichiers PDF d'un dossier donné"

# Depuis une spec OpenAPI (fichier ou URL), uniquement les opérations de lecture
mcp-gen from-openapi https://petstore3.swagger.io/api/v3/openapi.json -i "uniquement les opérations de lecture"

# Serveur HTTP au lieu de stdio, sans confirmation, dans un dossier choisi
mcp-gen new "conversion de devises" -t http -y -o ./mcp/devises
```

| Option | Rôle |
|---|---|
| `-n, --name <nom>` | nom du projet en kebab-case (sinon dérivé de la description ou du titre de la spec) |
| `-o, --out <dossier>` | dossier du projet (défaut : `./<nom>`) |
| `-t, --transport stdio\|http` | transport du serveur généré (défaut : `stdio`) |
| `-y, --yes` | ne pas demander de confirmation du plan (obligatoire hors terminal interactif) |
| `-f, --force` | écraser le dossier s'il existe déjà |
| `-m, --model <modèle>` | modèle Claude (défaut : `MCP_GEN_MODEL`, sinon `claude-sonnet-5-5`) |
| `-i, --instruction <consigne>` | `from-openapi` uniquement : consigne de filtrage des opérations |

Codes de sortie : `0` MCP validé · `1` erreur de configuration ou d'entrée · `2` MCP non validé (voir `GENERATION-REPORT.md`) · `3` génération annulée.

## Ce que contient un MCP généré

```
<nom>/
  README.md            outils, variables, lancement, branchement, « Données traitées »
  .env.example         variables d'environnement nécessaires (sans aucune valeur secrète)
  mcp-config.json      snippets Claude Desktop et Claude Code
  mcp-gen.plan.json    plan qui a servi à la génération
  src/schemas/*.ts     paramètres de chaque outil (déterministes)
  src/impl/*.ts        logique de chaque outil (écrite par Claude, ou par template pour OpenAPI)
  tests/*.test.ts      tests Vitest de chaque outil
```

## Développement

```bash
npm test            # tests unitaires (rapides, IA simulée)
npm run test:e2e    # bout en bout : génère, installe, compile, teste et démarre de vrais MCP (accès au registre npm, environ 1 min)
npm run test:all    # tout
npm run typecheck
```

### Structure du dépôt

```
src/                 code du générateur (CLI, pipeline, IA, template, validation, OpenAPI)
templates/mcp-ts/    fichiers statiques copiés dans chaque MCP généré
tests/unit/          tests unitaires
tests/e2e/           tests de bout en bout
tests/fixtures/      plans, réponses IA simulées, spec Petstore
docs/                besoin, cahier des charges, user stories, stories techniques, documentation
```

Documentation complète (guide utilisateur + maintenance) : `docs/06-documentation.md`.
