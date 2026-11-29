# 03 — User stories : générateur de serveurs MCP (`mcp-gen`)

_Version 1 — 2026-11-29 — statut : en attente de validation_
_Source : `docs/02-cahier-des-charges.md` (validé le 2026-11-29)_

**Rôles**
- **Développeur** : la personne qui utilise `mcp-gen` (Ali).
- **Utilisateur du MCP** : la personne qui utilise le MCP généré dans son client IA (Claude Desktop / Claude Code).

---

## Epic 1 — Configuration du générateur

### US-01 — Configurer l'accès à l'IA
**En tant que** développeur
**Je veux** que le générateur utilise ma clé API Anthropic définie dans mon environnement
**Afin de** générer des MCP sans saisir de secret dans la commande ni dans un fichier

```gherkin
Étant donné que la variable ANTHROPIC_API_KEY est définie
Quand je lance une génération
Alors le générateur utilise cette clé sans me la demander

Étant donné que la variable ANTHROPIC_API_KEY n'est pas définie
Quand je lance une génération
Alors la génération s'arrête immédiatement
Et un message m'explique comment définir la clé
Et aucun fichier n'est créé
```
- **Priorité** : Must
- **Dépendances** : aucune

### US-02 — Choisir le modèle d'IA
**En tant que** développeur
**Je veux** pouvoir choisir le modèle Claude utilisé pour une génération
**Afin d'**arbitrer entre qualité et coût

```gherkin
Étant donné que je ne précise aucun modèle
Quand je lance une génération
Alors le modèle par défaut est utilisé

Étant donné que je précise un modèle via une option ou une variable d'environnement
Quand je lance une génération
Alors ce modèle est utilisé
```
- **Priorité** : Could
- **Dépendances** : US-01

---

## Epic 2 — Génération depuis un texte libre

### US-03 — Décrire mon besoin en une commande
**En tant que** développeur
**Je veux** lancer une génération en décrivant mon besoin en langage naturel
**Afin d'**obtenir un MCP sans écrire de code moi-même

```gherkin
Étant donné que la clé API est configurée
Quand je lance « mcp-gen new "un MCP qui liste et lit les fichiers PDF d'un dossier" »
Alors un projet de serveur MCP est créé dans un nouveau dossier
Et le MCP utilise le transport stdio par défaut
```
- **Priorité** : Must
- **Dépendances** : US-01

### US-04 — Relire et confirmer le plan des outils
**En tant que** développeur
**Je veux** voir la liste des outils prévus (nom, description, paramètres, variables d'environnement) avant que le code soit écrit
**Afin de** corriger le tir si le générateur a mal compris mon besoin, sans gaspiller de temps ni d'appels IA

```gherkin
Étant donné que j'ai lancé une génération
Quand le plan des outils est prêt
Alors il m'est affiché de façon lisible
Et le générateur me demande de confirmer avant de continuer

Quand je refuse le plan
Alors la génération s'arrête
Et aucun fichier n'est créé
```
- **Priorité** : Must
- **Dépendances** : US-03

### US-05 — Passer la confirmation
**En tant que** développeur
**Je veux** une option pour enchaîner la génération sans confirmation du plan
**Afin d'**utiliser le générateur dans un script ou quand je suis sûr de mon besoin

```gherkin
Étant donné que je lance une génération avec l'option --yes
Quand le plan des outils est prêt
Alors il est affiché
Et la génération continue sans me poser de question
```
- **Priorité** : Should
- **Dépendances** : US-04

### US-06 — Choisir le nom et l'emplacement du projet
**En tant que** développeur
**Je veux** pouvoir nommer le projet et choisir son dossier de sortie, sans risquer d'écraser un dossier existant
**Afin de** ranger mes MCP comme je le souhaite, en toute sécurité

```gherkin
Étant donné que je ne précise pas de nom
Quand je lance une génération
Alors le nom du projet est dérivé de ma description

Étant donné que je précise un nom et un dossier de sortie
Quand je lance une génération
Alors le projet est créé à cet emplacement avec ce nom

Étant donné que le dossier de sortie existe déjà et n'est pas vide
Quand je lance une génération sans option de forçage
Alors la génération s'arrête avant tout appel à l'IA
Et le dossier existant n'est pas modifié
```
- **Priorité** : Must
- **Dépendances** : US-03

---

## Epic 3 — Contenu du MCP généré

### US-07 — Recevoir un projet prêt à l'emploi
**En tant que** développeur
**Je veux** que le projet généré contienne un README, un fichier d'exemple des variables d'environnement et le snippet de configuration client
**Afin de** brancher le MCP dans Claude Desktop ou Claude Code sans recherche supplémentaire

```gherkin
Étant donné qu'une génération s'est terminée avec succès
Quand j'ouvre le dossier du projet
Alors je trouve un README décrivant le rôle du MCP, ses outils, ses variables d'environnement et son lancement
Et je trouve un fichier .env.example listant toutes les variables nécessaires
Et je trouve un snippet de configuration pour Claude Desktop et pour Claude Code

Étant donné que je colle le snippet dans la configuration de Claude Desktop
Quand je redémarre Claude Desktop
Alors le MCP apparaît avec ses outils
```
- **Priorité** : Must
- **Dépendances** : US-03

### US-08 — Ne jamais exposer de secret
**En tant que** développeur
**Je veux** que les secrets (clé API, jetons d'API cibles) ne soient jamais écrits dans les fichiers générés ni dans les journaux
**Afin de** pouvoir partager ou versionner un MCP généré sans fuite

```gherkin
Étant donné qu'une génération s'est terminée
Quand le générateur contrôle les fichiers produits
Alors aucun secret n'y figure en clair
Et chaque secret nécessaire est lu depuis une variable d'environnement listée dans .env.example

Étant donné qu'un secret est détecté dans un fichier généré
Quand le contrôle s'exécute
Alors la génération est marquée en échec avec le fichier concerné
```
- **Priorité** : Must
- **Dépendances** : US-07

### US-09 — Recevoir des tests pour chaque outil
**En tant que** développeur
**Je veux** que chaque outil du MCP généré soit accompagné de tests automatisés
**Afin de** pouvoir faire évoluer le MCP en sachant s'il fonctionne toujours

```gherkin
Étant donné qu'une génération s'est terminée avec succès
Quand je lance la commande de test du projet généré
Alors au moins un test par outil s'exécute
Et tous les tests passent
```
- **Priorité** : Should
- **Dépendances** : US-07

### US-10 — Connaître les données traitées par le MCP
**En tant qu'**utilisateur du MCP
**Je veux** que le README indique quelles données le MCP peut lire ou transmettre, et vers où
**Afin d'**évaluer les enjeux de confidentialité (RGPD) avant de l'utiliser avec des données clients

```gherkin
Étant donné qu'une génération s'est terminée
Quand j'ouvre le README du projet
Alors une section « Données traitées » liste, pour chaque outil, les données lues ou envoyées et leur destination
```
- **Priorité** : Should
- **Dépendances** : US-07

---

## Epic 4 — Validation automatique

### US-11 — Savoir que le MCP fonctionne
**En tant que** développeur
**Je veux** que le générateur vérifie automatiquement que le MCP s'installe, compile, passe ses tests et démarre en exposant tous les outils prévus
**Afin de** ne recevoir que des MCP réellement utilisables

```gherkin
Étant donné que le code du MCP a été généré
Quand la validation s'exécute
Alors les dépendances sont installées, le projet est compilé, les tests sont lancés
Et le serveur est démarré puis interrogé pour lister ses outils
Et la génération n'est déclarée réussie que si tous les outils du plan sont listés
```
- **Priorité** : Must
- **Dépendances** : US-04, US-07

### US-12 — Corriger automatiquement les erreurs
**En tant que** développeur
**Je veux** qu'en cas d'échec de la validation, le générateur tente de corriger le code lui-même
**Afin de** ne pas avoir à réparer manuellement des erreurs simples

```gherkin
Étant donné que la validation a échoué
Quand le générateur dispose encore de tentatives (3 au maximum)
Alors il corrige le code en tenant compte des erreurs constatées
Et il relance la validation

Étant donné qu'une correction réussit
Quand la validation passe
Alors la génération est déclarée réussie et le nombre de tentatives est indiqué
```
- **Priorité** : Must
- **Dépendances** : US-11

### US-13 — Comprendre un échec
**En tant que** développeur
**Je veux** un rapport clair quand le MCP n'a pas pu être validé
**Afin de** savoir quoi corriger moi-même ou comment reformuler mon besoin

```gherkin
Étant donné que la validation échoue encore après 3 tentatives de correction
Quand la génération se termine
Alors le projet est conservé
Et un rapport indique l'étape en échec et les erreurs
Et la génération est clairement présentée comme non validée
```
- **Priorité** : Must
- **Dépendances** : US-12

---

## Epic 5 — Génération depuis une spec OpenAPI

### US-14 — Transformer une API REST en MCP
**En tant que** développeur
**Je veux** générer un MCP à partir d'une spec OpenAPI (fichier local ou URL)
**Afin d'**exposer une API existante à Claude sans décrire chaque opération à la main

```gherkin
Étant donné une spec OpenAPI 3.0 ou 3.1 valide
Quand je lance « mcp-gen from-openapi ./petstore.yaml »
Alors chaque opération de la spec devient un outil du plan, avec le nom, la description et les paramètres issus de la spec
Et le MCP généré appelle réellement l'API
Et l'URL de base et l'éventuel jeton d'authentification sont lus depuis des variables d'environnement

Étant donné que je fournis une URL au lieu d'un fichier
Quand je lance la commande
Alors la spec est téléchargée puis traitée de la même façon
```
- **Priorité** : Should
- **Dépendances** : US-04, US-07, US-11

### US-15 — Restreindre les opérations exposées
**En tant que** développeur
**Je veux** ajouter une consigne en texte libre à une génération OpenAPI (ex. : « uniquement les opérations de lecture »)
**Afin de** ne pas exposer à Claude des actions que je ne souhaite pas

```gherkin
Étant donné une spec OpenAPI et la consigne « uniquement les opérations de lecture »
Quand le plan des outils est produit
Alors il ne contient que les opérations de lecture
```
- **Priorité** : Should
- **Dépendances** : US-14

### US-16 — Être prévenu face à une spec volumineuse
**En tant que** développeur
**Je veux** être averti quand une spec contient plus de 30 opérations, avec la possibilité de filtrer
**Afin d'**éviter un MCP surchargé, une génération longue et un coût élevé

```gherkin
Étant donné une spec OpenAPI de plus de 30 opérations
Quand je lance la génération
Alors un avertissement indique le nombre d'opérations
Et je peux choisir de tout garder ou de filtrer (consigne texte ou sélection)
```
- **Priorité** : Should
- **Dépendances** : US-14

### US-17 — Être informé d'une spec invalide
**En tant que** développeur
**Je veux** un message d'erreur clair si la spec est invalide ou inaccessible
**Afin de** corriger la source plutôt que d'obtenir un MCP bancal

```gherkin
Étant donné une spec OpenAPI invalide, illisible ou une URL inaccessible
Quand je lance la génération
Alors la génération s'arrête avant tout appel à l'IA
Et le message indique la cause
Et aucun fichier n'est créé
```
- **Priorité** : Should
- **Dépendances** : US-14

---

## Epic 6 — Transport et restitution

### US-18 — Générer un MCP accessible en HTTP
**En tant que** développeur
**Je veux** choisir le transport HTTP au lieu de stdio
**Afin d'**utiliser le MCP depuis un client distant ou de le partager sur un réseau

```gherkin
Étant donné que je lance une génération avec l'option de transport HTTP
Quand la génération réussit
Alors le MCP démarre en écoutant sur un port configurable
Et la validation interroge le serveur en HTTP
Et le snippet de configuration correspond à un accès HTTP
```
- **Priorité** : Should
- **Dépendances** : US-11

### US-19 — Obtenir un résumé de fin de génération
**En tant que** développeur
**Je veux** un résumé final (outils générés, résultat de la validation, durée, emplacement, consommation de tokens)
**Afin de** savoir en un coup d'œil ce que j'ai obtenu et ce que cela a coûté

```gherkin
Étant donné qu'une génération se termine (succès ou échec)
Quand le résumé s'affiche
Alors il indique les outils, le résultat de la validation, la durée, l'emplacement du projet et les tokens consommés
Et, en cas de succès, le snippet de configuration client
```
- **Priorité** : Should
- **Dépendances** : US-11

---

## Hors MVP

| # | Story | Priorité |
|---|-------|----------|
| US-20 | En tant que développeur, je veux modifier un MCP déjà généré en décrivant une évolution, afin de le faire évoluer sans tout régénérer | Could |
| US-21 | En tant que développeur, je veux générer depuis un fichier de spec maison (YAML) ou un schéma de base de données | Won't (MVP) |
| US-22 | En tant que développeur, je veux générer en Python ou en Java | Won't (MVP) |
| US-23 | En tant que développeur, je veux une interface web | Won't (MVP) |
| US-24 | En tant que développeur, je veux publier un MCP sur npm ou un registre MCP | Won't (MVP) |

---

## Proposition de périmètre MVP

**MVP = tous les Must + tous les Should**, livrés en deux lots :

| Lot | Stories | Résultat |
|-----|---------|----------|
| **Lot 1 — cœur (Must)** | US-01, US-03, US-04, US-06, US-07, US-08, US-11, US-12, US-13 | Texte libre → MCP stdio validé et corrigé automatiquement |
| **Lot 2 — compléments (Should)** | US-05, US-09, US-10, US-14 à US-19 | `--yes`, tests, section Données, OpenAPI, HTTP, résumé |

Hors MVP : US-02 (Could, simple à ajouter ensuite), US-20 à US-24.

---

## Annexe — Jeu d'essai (critère de réception n° 1)

Dix besoins simples, utilisés pour mesurer l'objectif « 8 sur 10 sans retouche » :

1. Lister et lire les fichiers PDF d'un dossier donné.
2. Convertir des montants entre devises à partir d'un taux fourni en paramètre.
3. Calculer la TVA (HT ↔ TTC) pour un taux donné.
4. Lire un fichier CSV et renvoyer les lignes filtrées sur une colonne.
5. Donner la date et l'heure courantes dans un fuseau horaire donné.
6. Gérer une liste de tâches stockée dans un fichier JSON local (ajouter, lister, terminer).
7. Compter les mots, lignes et caractères d'un fichier texte.
8. Récupérer la météo d'une ville via l'API publique Open-Meteo.
9. Valider le format d'un numéro SIRET (contrôle de Luhn).
10. Rechercher un mot-clé dans les fichiers Markdown d'un dossier.
