# 06 — Documentation : `mcp-gen` v0.1.0

_Livré le 2026-11-29. Sources : `02-cahier-des-charges.md`, `03-user-stories.md`, `04-stories-techniques.md`, code de `src/`._

---

# Partie 1 — Documentation utilisateur

## Objectif

`mcp-gen` crée en quelques minutes un **serveur MCP** : un petit programme qui donne à Claude (Desktop ou Code) de nouveaux outils, comme lire des fichiers, appeler une API ou faire un calcul. Vous décrivez le besoin et vous recevez un projet TypeScript complet, testé et vérifié, avec la configuration à coller dans Claude.

## Mise en route (une seule fois)

1. Installez Node.js 22 LTS.
2. Dans le dossier `mcp-generator` : `npm install && npm run build && npm link`.
3. Définissez votre clé : `export ANTHROPIC_API_KEY="..."` (sous Windows PowerShell : `$env:ANTHROPIC_API_KEY="..."`).

## Générer un MCP depuis une description

```bash
mcp-gen new "un MCP qui recherche un mot-clé dans les fichiers Markdown d'un dossier"
```

1. **Plan** : Claude propose la liste des outils (noms, paramètres, variables d'environnement, dépendances npm éventuelles).
2. **Confirmation** : relisez le plan, puis acceptez ou refusez. En cas de refus, rien n'est créé : reformulez la description plus précisément et relancez.
3. **Génération** : le squelette est créé, puis Claude écrit le code et les tests de chaque outil.
4. **Validation automatique** : contrôle des secrets, `npm install`, contrôle de structure, compilation, tests, puis démarrage du serveur et vérification que tous les outils sont exposés. En cas d'échec, Claude corrige le code (3 fois au maximum).
5. **Résumé** : statut (✅ VALIDÉ ou ❌ NON VALIDÉ), outils, durée, tokens consommés et snippets de configuration.

## Générer un MCP depuis une API existante (OpenAPI)

```bash
mcp-gen from-openapi ./mon-api.yaml
mcp-gen from-openapi https://exemple.fr/openapi.json -i "uniquement les opérations de lecture"
```

- Chaque opération de la spec devient un outil. Le code est produit sans IA, donc il est gratuit et reproductible.
- `-i` filtre les opérations selon une consigne. C'est le seul cas où Claude est sollicité, et la clé API est alors nécessaire.
- Au-delà de 30 opérations, l'outil vous prévient et vous propose de tout garder, de filtrer par consigne ou de sélectionner à la main.
- Variables à renseigner : `API_BASE_URL`, plus `API_TOKEN` (ou `API_USERNAME` / `API_PASSWORD`) si l'API est authentifiée.

## Brancher le MCP dans Claude

Après la génération, le résumé et le fichier `mcp-config.json` donnent :
- **Claude Desktop** : le bloc à ajouter dans `claude_desktop_config.json`, puis redémarrez Claude Desktop ;
- **Claude Code** : la commande `claude mcp add …` à lancer.

Remplacez chaque `<à renseigner>` par la vraie valeur, dans la configuration du client et **jamais dans le code**.

## Options utiles

| Option | Effet |
|---|---|
| `-n mon-nom` | nom du projet (kebab-case) |
| `-o ./dossier` | emplacement du projet (défaut : `./<nom>`) |
| `-t http` | serveur HTTP sur `127.0.0.1:3000/mcp` au lieu de stdio |
| `-y` | pas de confirmation (obligatoire dans un script ou une CI) |
| `-f` | écrase un dossier existant |
| `-m <modèle>` | autre modèle Claude (sinon `MCP_GEN_MODEL`, puis `claude-sonnet-5-5`) |

## Cas particuliers et limitations connues

- **Le code généré est exécuté sur votre machine** pendant la validation (installation, tests, démarrage). Relisez le plan, surtout les dépendances npm proposées.
- **MCP non validé** : le projet est conservé avec `GENERATION-REPORT.md` (étape en échec, erreurs, diagnostics). Corrigez `src/impl/<outil>.ts` ou relancez avec une description plus précise et `--force`.
- **Échec à l'installation** (dépendance npm introuvable) : pas de correction automatique. Relancez en précisant la bibliothèque à utiliser, ou sans elle.
- **Données envoyées à Anthropic** : la description du besoin, le plan et le code des outils (et, avec `-i`, la liste des opérations). Aucune donnée métier n'est envoyée par le générateur. En revanche, les MCP générés transmettent leurs résultats à Claude : consultez la section « Données traitées » de leur README avant de les utiliser avec des données clients.
- **OpenAPI** : Swagger 2.0 n'est pas pris en charge (convertissez d'abord en OpenAPI 3). Les paramètres cookie sont ignorés. Pour OAuth2, fournissez un jeton déjà obtenu dans `API_TOKEN`. Si l'URL de serveur est relative, complétez `API_BASE_URL`.
- **Serveur HTTP** : il n'a pas d'authentification et écoute seulement en local par défaut. Avec Claude Desktop, il passe par le pont `mcp-remote` (via `npx`).
- **Pas de modification incrémentale** : pour faire évoluer un MCP, modifiez son code ou régénérez-le.
- **Windows** : pris en charge en « best effort » (non testé).

## FAQ

**Combien coûte une génération ?** Le nombre de tokens est affiché à la fin. Pour 5 outils au plus, une génération en texte libre fait 2 appels sans correction (plan + code), puis un appel de plus par correction (3 au maximum). Au-delà de 5 outils, il faut un appel de code supplémentaire par lot de 5. La conversion OpenAPI sans `-i` ne coûte rien.

**Puis-je générer sans terminal interactif (script, CI) ?** Oui, avec `-y`. Sans cette option, `mcp-gen` refuse de démarrer.

**Le MCP généré est-il modifiable ?** Oui. C'est un projet TypeScript normal : `npm run build`, `npm test`, `npm start`. Ne modifiez pas `src/schemas/`, `src/tools/index.ts`, `src/server.ts` ni `src/lib/` sans raison : ils sont générés depuis le plan (`mcp-gen.plan.json`).

**Comment ajouter un paramètre à un outil ?** Ajoutez-le dans `src/schemas/<outil>.ts` (Zod), puis utilisez-le dans `src/impl/<outil>.ts`.

---

# Partie 2 — Documentation technique

## Architecture

```
cli.ts ─► pipeline.ts ─┬─ generateFromText : planner (LLM) → confirm → renderSkeleton → codegen (LLM) → validateAndRepair
                       └─ generateFromOpenApi : readOpenApi → convertOpenApi → [filter (LLM)] → confirm → renderSkeleton + http codegen → validateAndRepair
validateAndRepair : validateProject (security → install → contract → build → tests → start) ⟲ repairToolCode (LLM, ≤ 3) → report
```

| Module | Rôle | Stories |
|---|---|---|
| `src/cli.ts`, `src/cli-io.ts` | commandes commander, prompts @clack, codes de sortie | ST-01 |
| `src/config.ts` | clé, modèle, constantes (`MAX_REPAIR_ATTEMPTS`, seuil 30, version du SDK) | ST-01 |
| `src/io.ts` | interface `Io` + `ScriptedIo` (tests) | ST-04 |
| `src/llm/` | `LlmClient`, `AnthropicClient` (outil forcé + validation Zod + 2e tentative), `FakeLlm` | ST-02 |
| `src/plan/` | schéma Zod du plan, planificateur, affichage | ST-04 |
| `src/template/` | rendu du squelette, snippets, README, expressions Zod | ST-03, ST-09, ST-10 |
| `templates/mcp-ts/` | fichiers statiques du MCP généré (`server.ts`, `lib/types.ts`, `lib/env.ts`, `lib/http.ts`) | ST-03, ST-11 |
| `src/codegen/` | prompts et génération du code des outils (lots de 5) | ST-05 |
| `src/security/` | détection de secrets, variables non déclarées | ST-06 |
| `src/validate/` | exécution des étapes, client MCP stdio / HTTP | ST-07, ST-12 |
| `src/repair/` | boucle de correction | ST-08 |
| `src/report/` | résumé terminal, `GENERATION-REPORT.md` | ST-08, ST-13 |
| `src/openapi/` | lecture (swagger-parser), conversion déterministe, filtre LLM, code HTTP templaté | ST-11 |

## Modèle de données : le plan (`src/plan/schema.ts`)

`Plan { serverName, description, tools[], envVars[], dependencies[], auth? }`. Chaque `Tool { name, description, params[], readOnly, envVars[], dataHandled, http? }` a des `Param { name, type, items?, enum?, description, required }`.
- `PlanSchema` applique les contrôles de cohérence : noms uniques, variables référencées déclarées.
- `LlmPlanSchema` est la variante demandée au modèle, sans `http` ni `auth`.
- Le plan est la seule source du squelette. Il est enregistré dans `mcp-gen.plan.json` du projet généré.

## Contrat du MCP généré

- `src/schemas/<outil>.ts` (déterministe) : `inputSchema` (Zod raw shape), `type Args`, `meta`.
- `src/impl/<outil>.ts` : `export async function run(args: Args): Promise<ToolResult>`. Écrit par le LLM, ou par template pour OpenAPI.
- `tests/<outil>.test.ts` : Vitest, sans réseau.
- **Le LLM ne peut écrire que ces deux derniers chemins**, pour les outils du plan (`toolFilesToMap`). Toute autre proposition est ignorée.
- `server.ts` transforme les exceptions en résultats `isError`. Les variables d'environnement sont lues à l'appel (`requireEnv`).

## Dépendances

Générateur : `@anthropic-ai/sdk` 1.14, `@modelcontextprotocol/sdk` 1.32.2 (client de validation), `zod` 4, `commander` 15, `@clack/prompts` 1.9, `@apidevtools/swagger-parser` 13 ; dev : `typescript` 7, `vitest` 5, `tsx`.
MCP générés : SDK `1.32.2` (figé), `zod ^4.6`, `typescript ^7.0.2`, `vitest ^5.1.2`, `@types/node ^22`. Les versions sont définies dans `GENERATED_VERSIONS` (`src/template/render.ts`) et `MCP_SDK_VERSION` (`src/config.ts`).

## Tests

```bash
npm test            # 46 tests unitaires, ~2 s, IA simulée
npm run test:e2e    # 7 tests de bout en bout, ~1 min, registre npm requis
npm run test:all
npm run typecheck
```

Les tests de bout en bout couvrent : le squelette en stdio et en HTTP ; un outil manquant ; le texte libre avec une correction réussie ; l'échec après 3 tentatives ; Petstore à 100 % (19/19) ; et le filtre par consigne en HTTP.

**Non couvert automatiquement** : les appels réels à l'API Anthropic (prompts, qualité du code produit). À valider avec le jeu d'essai de `03-user-stories.md` (annexe), avec une vraie clé.

## Points de vigilance pour la maintenance

- **Montée de version du SDK MCP** : mettez à jour `MCP_SDK_VERSION`, puis lancez `npm run test:e2e`. Le template utilise `McpServer.registerTool`, `StdioServerTransport` et `StreamableHTTPServerTransport` en mode sans état.
- **Prompts** (`src/plan/planner.ts`, `src/codegen/prompts.ts`, `src/repair/repair.ts`) : toute modification doit être validée sur le jeu d'essai réel. Les tests avec `FakeLlm` ne mesurent pas la qualité.
- **TypeScript 7** (compilateur natif) dans le générateur et les projets générés : si un problème de compatibilité apparaît, repassez `GENERATED_VERSIONS.typescript` en `^5.9`.
- **Détecteur de secrets** : il fonctionne par motifs et par entropie. Il peut produire de faux positifs (ce qui déclenche une correction) ou laisser passer des secrets d'un format inconnu. Ajoutez des motifs dans `RULES`.
- **Exécution de code non fiable** : la validation lance du code généré avec l'environnement de l'utilisateur, moins `ANTHROPIC_API_KEY`. Une isolation (conteneur) serait une évolution utile.
- **Dépendances npm du plan** : une version absente vaut `latest`, donc les installations ne sont pas reproductibles. Le `package-lock.json` généré fige ensuite les versions.

## Évolutions identifiées (hors MVP)

US-20 (modification incrémentale depuis `mcp-gen.plan.json`), US-21 à US-24 (spec YAML maison, schéma de BDD, Python / Java, interface web, publication). Pistes techniques : isolation de la validation, authentification du transport HTTP, cache de `node_modules` partagé entre générations.

## Traçabilité

| User story | Story technique | Code principal | Test |
|---|---|---|---|
| US-01 | ST-01, ST-02 | `config.ts`, `llm/anthropic.ts` | `unit/naming-config`, `unit/pipeline` |
| US-02 (Could) | ST-01 | `config.ts` (`--model`, `MCP_GEN_MODEL`) | `unit/naming-config` |
| US-03, US-04, US-05 | ST-04 | `plan/`, `pipeline.ts` | `unit/plan`, `unit/pipeline`, `e2e/pipeline` |
| US-06 | ST-01 | `pipeline.ts` (`prepareTarget`), `util/naming.ts` | `unit/pipeline`, `unit/naming-config` |
| US-07, US-10 | ST-03, ST-09, ST-10 | `template/` | `unit/render`, `e2e/pipeline` |
| US-08 | ST-06 | `security/secrets.ts` | `unit/secrets` |
| US-09 | ST-05, ST-13 | `codegen/`, étape « contract » | `unit/render`, `e2e/skeleton` |
| US-11 | ST-07 | `validate/` | `e2e/skeleton` |
| US-12, US-13 | ST-08 | `repair/`, `report/` | `e2e/pipeline`, `unit/render` |
| US-14 à US-17 | ST-11 | `openapi/` | `unit/openapi`, `unit/pipeline`, `e2e/pipeline` |
| US-18 | ST-12 | `render.ts` (`renderIndex`), `validate.ts` | `e2e/skeleton`, `e2e/pipeline` |
| US-19 | ST-13 | `report/report.ts` | `unit/render` |
