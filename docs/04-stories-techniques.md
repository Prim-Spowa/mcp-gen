# 04 — Stack et stories techniques : `mcp-gen`

_Version 1 — 2026-11-29 — statut : en attente de validation_
_Source : `docs/03-user-stories.md` (validé le 2026-11-29)_

---

## 1. Stack retenue

**Générateur : TypeScript sur Node.js 22 LTS, distribué comme CLI npm.**

Justification :
- **Même écosystème que les MCP générés.** Le générateur réutilise le SDK MCP officiel (`@modelcontextprotocol/sdk` 1.32.x) côté **client** pour interroger le serveur généré pendant la validation. Node est déjà nécessaire pour builder les MCP générés, donc aucune dépendance supplémentaire.
- **SDK Anthropic officiel en TypeScript** (`@anthropic-ai/sdk` 1.x), avec tool use / sortie JSON structurée pour obtenir un plan validable.
- **Simplicité** : un seul langage, une CLI installable par `npm i -g` ou lancée par `npx`.
- **Maintenance** : schémas partagés entre le plan, le template et la validation (Zod), et tests rapides avec Vitest.

| Rôle | Bibliothèque |
|------|--------------|
| CLI | `commander` |
| Interactions (confirmation, sélection) | `@clack/prompts` |
| Schémas / validation du plan | `zod` |
| IA | `@anthropic-ai/sdk` |
| Client MCP (validation) | `@modelcontextprotocol/sdk` |
| OpenAPI (parse, `$ref`, validation) | `@apidevtools/swagger-parser` |
| Tests | `vitest` |

**Alternative : Java 21 + Spring Boot / Spring Shell + Spring AI**, plus proche de ta stack quotidienne. Je ne la retiens pas : il faudrait de toute façon Node pour builder et tester les MCP TypeScript générés, le client MCP Java est moins mature que le client TypeScript, et le démarrage d'une JVM alourdit une CLI.

**MCP générés :** TypeScript, SDK MCP 1.32.x (version figée dans le template), Zod pour les paramètres, Vitest pour les tests, transport stdio ou Streamable HTTP.

---

## 2. Architecture

```
mcp-gen new "<besoin>"            mcp-gen from-openapi <fichier|url>
        │                                   │
        ▼                                   ▼
  ┌──────────────┐                ┌───────────────────┐
  │ Planificateur│ ◄── LLM        │ Lecteur OpenAPI   │ (déterministe)
  │  texte libre │                │ + filtre (LLM opt)│
  └──────┬───────┘                └─────────┬─────────┘
         └──────────────┬───────────────────┘
                        ▼
               Plan (JSON validé Zod)  ──► affichage + confirmation (--yes)
                        │
                        ▼
  ┌─────────────────────────────────────────────────────┐
  │ Rendu du template (squelette fixe)                  │
  │ + Génération du code des outils et des tests (LLM)  │
  │   (texte libre : LLM ; OpenAPI : appel HTTP templaté)│
  └──────────────────────┬──────────────────────────────┘
                         ▼
     Contrôle des secrets → Validation (install, build, tests, listTools)
                         │ échec
                         ▼
              Réparation (LLM, ≤ 3 tentatives) ──► rapport
                         ▼
                   Résumé final + snippets
```

### Arborescence du générateur
```
mcp-generator/
  src/
    cli.ts               # commander : new, from-openapi
    config.ts            # env (ANTHROPIC_API_KEY, MCP_GEN_MODEL), options
    pipeline.ts          # orchestration des étapes
    llm/                 # interface LlmClient + AnthropicClient + FakeLlm (tests)
    plan/                # schéma Zod du plan, planificateur texte, affichage
    openapi/             # lecture spec, conversion opérations → plan, filtre
    template/            # fichiers du squelette + moteur de rendu
    codegen/             # génération code outils + tests (LLM)
    security/            # scanner de secrets
    validate/            # install, build, tests, démarrage + listTools
    repair/              # boucle de correction
    report/              # résumé, rapport d'échec, tokens
  templates/mcp-ts/      # squelette du MCP généré
  tests/                 # tests du générateur (FakeLlm, aucun appel réseau à l'IA)
```

### Structure d'un MCP généré
```
<nom>/
  package.json  tsconfig.json  .gitignore  .env.example
  README.md                  # rôle, outils, variables, lancement, « Données traitées »
  mcp-config.json            # snippets Claude Desktop / Claude Code
  src/index.ts               # point d'entrée, choix du transport (fixe)
  src/server.ts              # enregistre les outils (fixe)
  src/tools/index.ts         # liste des outils (généré, déterministe)
  src/tools/<outil>.ts       # nom, description, schéma Zod, handler (écrit par le LLM)
  tests/<outil>.test.ts      # tests unitaires (écrits par le LLM)
```

Règle structurante : **le LLM n'écrit que dans `src/tools/<outil>.ts` et `tests/<outil>.test.ts`.** Tout le reste vient du template. Chaque fichier d'outil respecte un contrat fixe (`export const tool = { name, description, inputSchema, handler }`), vérifié à la validation.

---

## 3. Stories techniques

**Definition of Done commune** (s'applique à toutes les stories) :
- [ ] Code TypeScript strict, sans `any` non justifié, lint OK
- [ ] Tests unitaires Vitest ajoutés et verts (IA simulée par `FakeLlm`, aucun appel réel à l'API dans les tests)
- [ ] Aucun secret dans le code ni dans les logs
- [ ] `PROJET.md` mis à jour, README complété si la story ajoute une commande ou une option

### Lot 1 — Cœur (Must)

#### ST-01 — Initialiser le générateur et la CLI · _US-01, US-06_ · **1 j**
Projet npm TypeScript, binaire `mcp-gen`, commandes `new` et `from-openapi` (cette dernière renvoie « non disponible » jusqu'à ST-11), options `--name`, `--out`, `--force`, `--yes`, `--transport`.
- [ ] Init projet (package.json, tsconfig, vitest, .gitignore, README)
- [ ] `config.ts` : lecture `ANTHROPIC_API_KEY` (erreur claire + aucun fichier créé si absente), `MCP_GEN_MODEL` (défaut : `claude-sonnet-5-5`)
- [ ] Dérivation du nom depuis la description (slug kebab-case, longueur bornée)
- [ ] Contrôle du dossier de sortie **avant tout appel à l'IA** : refus s'il existe et n'est pas vide, sauf `--force`
- Points d'attention : codes de sortie distincts (0 succès, 1 erreur utilisateur, 2 échec de validation).

#### ST-02 — Abstraction de l'IA · _US-01 (socle), US-19 (tokens)_ · **0,5 j**
Interface `LlmClient` avec `generateJson(schema, prompt)` (tool use forcé, sortie validée par Zod, nouvelle tentative si JSON invalide) et `generateFiles(prompt)`. Implémentations `AnthropicClient` et `FakeLlm` (réponses scriptées pour les tests). Comptage cumulé des tokens d'entrée et de sortie.
- [ ] Interface + implémentations
- [ ] Gestion des erreurs API (clé invalide, quota, réseau) → messages clairs, clé jamais affichée
- [ ] Compteur de tokens

#### ST-03 — Template du MCP et moteur de rendu · _US-03, US-07_ · **1 j**
Squelette `templates/mcp-ts/` avec placeholders, rendu à partir du plan : `package.json` (SDK figé), `index.ts` (stdio), `server.ts`, `tools/index.ts`, `.env.example`, `mcp-config.json`, README de base.
- [ ] Fichiers du template
- [ ] Moteur de rendu simple (remplacement de variables + boucles sur les outils, sans dépendance lourde)
- [ ] Snippets Claude Desktop (`mcpServers` avec `command`/`args`/`env`) et Claude Code (`claude mcp add …`)
- [ ] Test : un plan fictif rendu à la main compile et démarre (via ST-07)

#### ST-04 — Planificateur texte libre et confirmation · _US-03, US-04_ · **1 j**
Prompt système décrivant les règles MCP (noms d'outils en snake_case, descriptions claires pour l'IA cliente, paramètres typés, secrets en variables d'environnement). Sortie : `Plan { serverName, description, tools[{ name, description, params (JSON Schema simplifié), envVars[], dataHandled }], envVars[] }`.
- [ ] Schéma Zod du plan + validation (noms uniques, snake_case, au moins un outil)
- [ ] Prompt + appel `generateJson`
- [ ] Affichage lisible du plan (tableau en terminal)
- [ ] Confirmation `@clack/prompts` ; refus → arrêt, aucun fichier créé
- Note : l'option `--yes` (US-05, lot 2) est triviale ici et sera branchée dès cette story.

#### ST-05 — Génération du code des outils · _US-03 (et socle US-09)_ · **1 j**
Pour chaque outil du plan : le LLM écrit `src/tools/<outil>.ts` et `tests/<outil>.test.ts` en respectant le contrat. Le contexte fourni contient le plan complet, le contrat et un exemple d'outil de référence.
- [ ] Prompt de génération (un appel par outil, ou un seul appel si ≤ 5 outils)
- [ ] Écriture restreinte aux chemins autorisés (tout autre chemin proposé par le LLM est rejeté)
- [ ] Règles imposées aux tests : aucun appel réseau réel (mock de `fetch`), fichiers temporaires pour les accès disque
- Points d'attention : les tests sont nécessaires à la validation (US-11), donc ils sont produits dès le lot 1 ; US-09 (lot 2) ajoute le contrôle « au moins un test par outil ».

#### ST-06 — Contrôle des secrets · _US-08_ · **0,5 j**
Scanner des fichiers générés : motifs connus (clés `sk-ant-…`, `sk-…`, `ghp_…`, AWS, JWT, chaînes à forte entropie affectées à des variables `*key*`, `*token*`, `*secret*`, `*password*`) et valeur exacte de `ANTHROPIC_API_KEY`. Vérifie aussi que chaque `process.env.X` utilisé figure dans `.env.example`.
- [ ] Scanner + liste de motifs
- [ ] Rapport (fichier, ligne, motif, valeur masquée)
- [ ] Échec de génération si un secret est trouvé

#### ST-07 — Validation automatique · _US-11_ · **1 j**
Étapes successives, chacune avec un timeout et une capture de sortie : `npm install` → `tsc` → `vitest run` → démarrage du serveur via `StdioClientTransport` du SDK, `listTools()`, comparaison avec le plan → arrêt propre du serveur.
- [ ] Exécuteur de commandes (timeout, sortie tronquée pour le LLM)
- [ ] Contrôle du contrat de chaque fichier d'outil
- [ ] Client MCP + comparaison outils attendus / exposés
- [ ] Résultat structuré `{ step, ok, errors[] }`
- Points d'attention : l'utilisateur est prévenu que le code généré est exécuté localement. Le cache npm est réutilisé pour garder une génération sous 5 minutes.

#### ST-08 — Réparation et rapport d'échec · _US-12, US-13_ · **1 j**
En cas d'échec : le LLM reçoit les erreurs de l'étape, les fichiers d'outils et de tests concernés et le contrat, puis renvoie des fichiers corrigés (toujours limités aux chemins autorisés). Ensuite, nouvelle validation, avec 3 tentatives au maximum. Au-delà, le projet est conservé avec `GENERATION-REPORT.md` (étape en échec, erreurs, tentatives) et le code de sortie 2.
- [ ] Prompt de réparation
- [ ] Boucle bornée
- [ ] Rapport d'échec + message terminal sans ambiguïté (« NON VALIDÉ »)

#### ST-09 — README généré complet · _US-07_ · **0,5 j**
README généré depuis le plan : rôle, tableau des outils et paramètres, variables d'environnement, lancement, branchement (renvoi vers `mcp-config.json`).
- [ ] Rendu du README
- [ ] Test de rendu (snapshot)

### Lot 2 — Compléments (Should)

#### ST-10 — Section « Données traitées » · _US-10_ · **0,25 j**
Le champ `dataHandled` du plan (données lues/envoyées, destination) est rendu dans une section dédiée du README.

#### ST-11 — Génération depuis OpenAPI · _US-14, US-15, US-16, US-17_ · **1,5 j**
- Lecture du fichier ou de l'URL, puis `SwaggerParser.validate` (résolution des `$ref`). Si la spec est invalide ou inaccessible : arrêt avant tout appel IA, sans aucun fichier créé (US-17).
- Conversion **déterministe** de chaque opération en outil : `operationId` (ou méthode + chemin) → nom en snake_case, `summary`/`description` → description, paramètres path/query/header et corps JSON → schéma. Variables `API_BASE_URL` (défaut : `servers[0]`) et `API_TOKEN` si un `securityScheme` est déclaré.
- Filtre par consigne texte (US-15) : le LLM reçoit la liste des opérations et renvoie la liste des opérations à garder. Seul ce choix passe par le LLM.
- Seuil de 30 opérations (US-16) : avertissement, puis choix entre « tout garder », « filtrer par consigne » et « sélection manuelle » (multi-sélection).
- **Code des outils généré par template** (appel HTTP générique typé, construction d'URL, en-têtes, authentification), puis passage dans la même validation que ST-07.
- [ ] Lecteur et validateur
- [ ] Conversion opérations → plan
- [ ] Filtre LLM + seuil + sélection
- [ ] Template d'outil HTTP + tests (fetch mocké)
- [ ] Test d'acceptation sur la spec Petstore (100 % des opérations exposées)

#### ST-12 — Transport HTTP · _US-18_ · **1 j**
Option `--transport http` : `index.ts` utilise `StreamableHTTPServerTransport` (port lu dans `PORT`, défaut 3000, écoute sur `127.0.0.1` par défaut). La validation utilise `StreamableHTTPClientTransport`, sur un port libre choisi automatiquement. Le snippet de configuration est adapté (`url`).
- Points d'attention : pas d'authentification sur le serveur HTTP dans le MVP, d'où l'écoute en local par défaut et un avertissement dans le README.

#### ST-13 — Options et contrôles finaux · _US-05, US-09, US-19_ · **0,5 j**
- `--yes` (déjà branché en ST-04) : test dédié.
- Contrôle « au moins un test par outil » ajouté à la validation (US-09).
- Résumé final : outils, résultat, durée, emplacement, tokens, snippet (US-19).

---

## 4. Plan de développement et estimation

| Ordre | Story | Lot | Estimation |
|-------|-------|-----|-----------|
| 1 | ST-01 Init + CLI | 1 | 1 j |
| 2 | ST-02 Abstraction IA | 1 | 0,5 j |
| 3 | ST-03 Template + rendu | 1 | 1 j |
| 4 | ST-07 Validation | 1 | 1 j |
| 5 | ST-04 Planificateur | 1 | 1 j |
| 6 | ST-05 Code des outils | 1 | 1 j |
| 7 | ST-06 Secrets | 1 | 0,5 j |
| 8 | ST-08 Réparation | 1 | 1 j |
| 9 | ST-09 README | 1 | 0,5 j |
| 10 | ST-10 Données traitées | 2 | 0,25 j |
| 11 | ST-13 Options + résumé | 2 | 0,5 j |
| 12 | ST-11 OpenAPI | 2 | 1,5 j |
| 13 | ST-12 HTTP | 2 | 1 j |
| | **Total** | | **≈ 10,75 j** |

ST-07 passe avant ST-04 et ST-05 : un MCP « fait main » rendu par le template est validé de bout en bout avant de brancher l'IA.

---

## 5. Points à valider

1. **OpenAPI déterministe.** Pour les specs OpenAPI, je propose que le code des outils vienne d'un template d'appel HTTP plutôt que du LLM (l'IA ne sert qu'au filtrage). C'est plus fiable, gratuit et garantit 100 % des opérations. Le comportement fonctionnel reste celui de US-14.
2. **Tests réels avec l'IA.** Mon environnement de travail ne peut pas appeler l'API Anthropic. Je développe et teste tout avec l'IA simulée (`FakeLlm`) et je valide de bout en bout le template, la validation et OpenAPI. Le jeu d'essai des 10 besoins réels sera à lancer chez toi, avec ta clé.
3. **Modèle par défaut** : `claude-sonnet-5-5`, modifiable via `MCP_GEN_MODEL`. US-02 reste donc « Could », mais elle est couverte gratuitement.
