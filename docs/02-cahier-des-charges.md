# 02 — Cahier des charges : générateur de serveurs MCP (`mcp-gen`)

_Version 1 — 2026-11-29 — statut : validé le 2026-11-29_
_Source : `docs/01-besoin.md` (validé le 2026-11-29)_

---

## 1. Contexte et enjeux

Le **Model Context Protocol (MCP)** est un protocole ouvert qui permet à un assistant IA (Claude Desktop, Claude Code ou tout autre client MCP) d'utiliser des **outils** (actions appelables) et des **ressources** (données lisibles) exposés par un petit programme appelé **serveur MCP**.

Aujourd'hui, chaque nouveau serveur MCP s'écrit à la main : création du projet, installation du SDK, déclaration des outils et de leurs paramètres, gestion des erreurs, build, configuration côté client. Pour un besoin simple, cela représente plusieurs heures de travail répétitif.

**Enjeux :**
- Gagner du temps sur un travail répétitif et sujet aux erreurs.
- Pouvoir produire rapidement des connecteurs sur mesure, y compris pour les missions du studio d'intégration IA (cabinets d'expertise comptable).
- Garantir une qualité homogène (structure, tests, documentation) d'un MCP à l'autre.

## 2. Objectifs du projet

| # | Objectif | Indicateur |
|---|----------|------------|
| O1 | Générer un serveur MCP fonctionnel à partir d'une description en texte libre | Le MCP généré compile, démarre et expose les outils attendus sans retouche manuelle dans au moins 8 cas sur 10 sur un jeu d'essai de besoins simples |
| O2 | Générer un serveur MCP à partir d'une spec OpenAPI | 100 % des opérations de la spec Petstore (OpenAPI 3) deviennent des outils MCP listés par le serveur |
| O3 | Rendre le MCP immédiatement utilisable | Le snippet de configuration fourni suffit à brancher le MCP dans Claude Desktop / Claude Code |
| O4 | Générer rapidement | Durée d'une génération complète (validation incluse) : au plus 5 minutes |

## 3. Périmètre fonctionnel

### 3.1 Inclus (MVP)
- Outil en ligne de commande (CLI) `mcp-gen`.
- Entrée par **texte libre** et par **spec OpenAPI** (fichier local ou URL), en versions 3.0 et 3.1 de la spec.
- Génération **hybride** : squelette de projet déterministe (template) + conception et code des outils par Claude via l'API Anthropic.
- Serveurs MCP générés en **TypeScript** avec le **SDK MCP officiel**.
- Transport **stdio** par défaut, **HTTP** (Streamable HTTP) en option.
- **Validation automatique** du MCP généré, avec une boucle de correction automatique en cas d'échec.
- **Tests unitaires** générés pour chaque outil.
- Fichiers d'accompagnement : `README.md`, `.env.example`, snippet de configuration client.

### 3.2 Exclu (MVP)
- Interface web.
- Génération en Python, Java ou autre langage.
- Entrées par fichier de spec maison (YAML) ou par schéma de base de données.
- Publication automatique (npm, registre MCP) et hébergement distant des MCP.
- Modification incrémentale d'un MCP déjà généré (envisagée en évolution future).

## 4. Description détaillée des fonctionnalités

### F1 — Lancer une génération depuis un texte libre
L'utilisateur lance une commande avec une description du besoin, par exemple :
`mcp-gen new "un MCP qui liste et lit les fichiers PDF d'un dossier donné"`.
- Options : nom du projet, dossier de sortie, transport (`stdio` / `http`).
- Si aucun nom n'est fourni, le nom est dérivé de la description.
- Si le dossier de sortie existe déjà et n'est pas vide, la génération s'arrête sauf si l'utilisateur force l'écrasement.

### F2 — Lancer une génération depuis une spec OpenAPI
L'utilisateur fournit un fichier ou une URL de spec OpenAPI :
`mcp-gen from-openapi ./petstore.yaml`.
- Chaque opération (méthode + chemin) devient un outil MCP. Son nom, sa description et le schéma de ses paramètres viennent de la spec.
- Le code d'appel HTTP vers l'API est généré. L'URL de base et l'éventuel jeton d'authentification sont lus dans des variables d'environnement.
- Une description texte complémentaire peut être ajoutée (ex. : « n'expose que les opérations de lecture »).
- Une spec invalide ou illisible produit un message d'erreur clair, sans génération partielle.

### F3 — Concevoir les outils (plan de génération)
Avant d'écrire le code, le générateur produit un **plan** : la liste des outils, avec pour chacun son nom, sa description, le schéma de ses paramètres et les variables d'environnement nécessaires.
- Le plan est affiché à l'utilisateur.
- L'utilisateur confirme le plan avant la suite (comportement par défaut). L'option `--yes` permet de passer directement à la génération.

### F4 — Générer le projet
- Le squelette (structure, `package.json`, `tsconfig.json`, point d'entrée, transport, scripts de build et de test) vient d'un template fixe, toujours identique.
- Claude écrit uniquement le code des outils et leurs tests, dans des emplacements prévus par le template.
- Les secrets ne sont jamais écrits en dur dans le code. Ils sont lus depuis l'environnement et listés dans `.env.example`.

### F5 — Valider automatiquement le MCP généré
Après la génération, le générateur :
1. installe les dépendances ;
2. compile le projet ;
3. lance les tests générés ;
4. démarre le serveur et vérifie, via le protocole MCP, que chaque outil du plan est bien listé.

En cas d'échec, les erreurs sont renvoyées à Claude pour correction. Le nombre de tentatives est limité (proposition : 3). Au-delà, le projet est laissé en place avec un rapport d'échec explicite.

### F6 — Restituer le résultat
En fin de génération, l'utilisateur obtient :
- un résumé (outils générés, résultat de la validation, durée, emplacement du projet) ;
- le snippet de configuration à coller dans Claude Desktop / Claude Code ;
- un `README.md` dans le projet généré (rôle du MCP, outils, variables d'environnement, lancement).

### F7 — Configurer le générateur
- La clé API Anthropic est lue depuis la variable d'environnement `ANTHROPIC_API_KEY`. Si elle manque, un message d'erreur clair s'affiche.
- Le modèle Claude utilisé est configurable, avec une valeur par défaut.

## 5. Contraintes

### 5.1 Techniques
- Les MCP générés sont en TypeScript, avec le SDK MCP officiel (`@modelcontextprotocol/sdk`), et exécutables avec Node.js (version LTS).
- La technologie du générateur lui-même sera choisie à l'étape 4 (stories techniques).
- L'outil fonctionne en priorité sur macOS et Linux. Windows est supporté en « best effort ».
- L'outil dépend de l'API Anthropic, donc d'une connexion internet pendant la génération.

### 5.2 Sécurité
- Aucun secret (clé API Anthropic, jetons des API cibles) n'est écrit dans les fichiers générés ni dans les journaux.
- Seules la description du besoin et la spec OpenAPI sont envoyées à l'API Anthropic. Aucune donnée métier ou donnée client n'est envoyée.
- Le code généré n'est exécuté que localement, pendant la validation (installation, build, tests, démarrage). L'utilisateur en est informé.

### 5.3 Réglementaires
- Pas d'exigence spécifique pour le MVP. Le README de chaque MCP généré comporte une section rappelant quelles données le MCP peut lire ou transmettre (point d'attention RGPD).

### 5.4 Coût
- Chaque génération consomme des appels à l'API Anthropic. Le coût doit rester modéré : proposition d'afficher la consommation (tokens) en fin de génération.

## 6. Délais et jalons

Aucune échéance ferme n'est fixée. L'objectif est un MVP utilisable rapidement.

| Jalon | Contenu |
|-------|---------|
| J1 | Cahier des charges, user stories et stories techniques validés |
| J2 | MVP : génération depuis un texte libre, en stdio, avec validation automatique |
| J3 | Génération depuis une spec OpenAPI |
| J4 | Transport HTTP, documentation finale, livraison |

## 7. Parties prenantes et rôles

| Partie prenante | Rôle |
|-----------------|------|
| Ali Guicheri | Porteur du projet, utilisateur principal, valideur de chaque étape |
| Clients du studio IA (futurs) | Utilisateurs indirects des MCP générés |
| Claude (assistant) | Conception et développement dans le cadre du pipeline |

## 8. Critères de réception

1. `mcp-gen new "<besoin>"` produit un projet qui compile, démarre et passe ses tests sur au moins 8 des 10 besoins simples du jeu d'essai (jeu à constituer à l'étape 3).
2. `mcp-gen from-openapi` sur la spec Petstore produit un MCP qui expose 100 % de ses opérations comme outils.
3. Un MCP généré, branché dans Claude Desktop ou Claude Code avec le snippet fourni, apparaît avec ses outils et répond à un appel.
4. Aucun secret ne figure dans les fichiers générés (vérification automatique).
5. Une génération complète prend au plus 5 minutes.
6. En cas d'échec après les tentatives de correction, un rapport explicite est produit et le projet n'est pas présenté comme valide.
7. Le générateur dispose de ses propres tests automatisés, qui passent.

## 9. Risques identifiés

| Risque | Impact | Mitigation |
|--------|--------|------------|
| Code généré par l'IA incorrect ou incomplet | MCP inutilisable | Squelette fixe, plan validé avant génération, validation automatique avec boucle de correction |
| Spec OpenAPI volumineuse (centaines d'opérations) | Trop d'outils, coût et durée élevés | Filtrage des opérations (option ou description complémentaire), au-delà de 30 opérations, avertissement et proposition de filtrage |
| Évolution du SDK MCP ou du protocole | Templates obsolètes | Version du SDK figée dans le template, mise à jour maîtrisée |
| Coût des appels API | Budget dépassé | Affichage de la consommation, nombre de tentatives de correction limité |
| Exécution locale d'un code généré | Effet indésirable sur la machine | Validation limitée à l'installation, au build, aux tests et au démarrage ; information claire de l'utilisateur |
| Besoin trop vague en texte libre | Plan inadapté | Affichage du plan et confirmation par l'utilisateur avant génération |

---

### Décisions sur les points « à préciser » (2026-11-29)
- F3 : confirmation du plan par défaut, option `--yes`.
- 5.1 : macOS et Linux en priorité, Windows en best effort.
- 5.3 : section « Données traitées » dans le README généré.
- 9 : seuil d'avertissement à 30 opérations OpenAPI.
