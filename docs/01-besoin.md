# 01 — Synthèse du besoin : générateur de serveurs MCP

_Version 1 — 2026-11-29 — statut : en attente de validation_

## Synthèse du besoin

- **Contexte** :
  Écrire un serveur MCP (Model Context Protocol) à la main prend du temps à chaque fois : structure du projet, SDK, déclaration des outils, validation des paramètres, configuration côté client. Ali veut un outil qui génère ces serveurs à la demande, à partir de la description d'un besoin.
  **[Hypothèse]** L'outil servira aussi à ses missions du studio IA (cabinets d'expertise comptable), où chaque client a ses propres connecteurs à brancher.

- **Objectif métier** :
  Passer d'un besoin exprimé (texte libre ou API existante) à un serveur MCP TypeScript fonctionnel, testé et prêt à brancher sur Claude, en quelques minutes plutôt qu'en quelques heures.

- **Utilisateurs cibles** :
  - Principal : Ali, développeur, qui utilise l'outil en ligne de commande.
  - Indirects : les utilisateurs finaux des MCP générés (lui-même, les clients du studio IA) via Claude Desktop ou Claude Code.

- **Fonctionnalités attendues** :
  1. **CLI** de génération (ex. : `mcp-gen new "<besoin>"`) qui produit un dossier de projet complet.
  2. **Deux modes d'entrée** :
     - **Texte libre** : description en langage naturel du besoin.
     - **Spec OpenAPI** (fichier ou URL) : chaque opération de l'API REST est transformée en outil MCP.
  3. **Génération hybride « squelette + IA »** :
     - Un template déterministe et fiable fournit la structure (projet TypeScript, SDK MCP officiel, transport, build, tests, README).
     - Claude (via l'API Anthropic) conçoit la liste des outils (noms, descriptions, schémas des paramètres) et écrit leur logique.
  4. **Serveurs générés en TypeScript** avec le SDK MCP officiel.
  5. **[Hypothèse]** Transport **stdio** par défaut (usage local), **HTTP** en option.
  6. **[Hypothèse]** **Validation automatique** du MCP généré : installation, compilation, démarrage du serveur et vérification que chaque outil est bien listé. Si ça échoue, Claude tente de corriger.
  7. **[Hypothèse]** **Tests unitaires générés** pour chaque outil.
  8. Snippet de **configuration client** (Claude Desktop / Claude Code) fourni avec chaque MCP généré.

- **Contraintes** :
  - Techniques : serveurs générés en TypeScript, SDK MCP officiel. L'outil appelle l'API Anthropic, donc il faut une clé API, fournie par variable d'environnement (jamais écrite dans le code généré).
  - Secrets des MCP générés (tokens d'API cibles) : passés par variables d'environnement, avec un `.env.example` généré.
  - Délais : **[Hypothèse]** un MVP utilisable rapidement, sans échéance ferme.
  - Budget : coût des appels à l'API Anthropic par génération, à garder raisonnable.
  - Légal : **[Hypothèse]** aucune donnée client ne transite par le générateur. Seule la description du besoin ou la spec OpenAPI est envoyée à l'API.

- **Périmètre exclu (MVP)** :
  - Interface web.
  - Langages autres que TypeScript (Python, Java).
  - Entrées par fichier de spec maison (YAML) ou par schéma de base de données.
  - Publication automatique des MCP (npm, registre MCP) et hébergement distant.
  - Modification d'un MCP déjà généré (régénération incrémentale) : **[Hypothèse]** reportée en « Could ».

- **Critères de succès** :
  - À partir d'une description texte simple, le MCP généré compile, démarre et expose les outils attendus **sans retouche manuelle** dans la grande majorité des cas.
  - À partir d'une spec OpenAPI publique (ex. : Petstore), chaque opération devient un outil MCP appelable.
  - Un MCP généré se branche dans Claude Desktop / Claude Code en copiant le snippet fourni.
  - Durée d'une génération : quelques minutes au plus.
