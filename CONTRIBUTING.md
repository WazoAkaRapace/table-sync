# Contribuer à Table Sync

Ce document suffit pour contribuer sans connaître le projet : installer, se repérer, vérifier, proposer. Les conventions détaillées, sous-système par sous-système, vivent dans [AGENTS.md](AGENTS.md) : c'est long, à consulter par section. Tout ce dont un contributeur a besoin au quotidien est ici ou lié depuis ici.

## Avant de commencer

- **Changement d'ampleur** — nouvelle fonctionnalité, nouveau système de règles, refonte d'une page : ouvrir d'abord une [issue](https://github.com/WazoAkaRapace/table-sync/issues) pour en parler. Le projet a des partis pris assumés (édition SRD 5.1 de 2014 uniquement, l'application aide sans automatiser, français par défaut) et un échange en amont évite une PR refusée.
- **Correction, amélioration ponctuelle, documentation** : une PR directe est la bienvenue.

## Environnement

| Outil | Version |
|---|---|
| Node.js | ≥ 22.14 (la CI et les images Docker tournent sous Node 26) |
| npm | celui installé avec Node |
| Docker | uniquement pour l'auto-hébergement, inutile pour développer |

```bash
git clone https://github.com/WazoAkaRapace/table-sync.git
cd table-sync
npm ci         # les trois workspaces, exactement comme verrouillés
npm run dev    # API sur http://localhost:4000, web sur http://localhost:5173
```

Ouvrir [http://localhost:5173](http://localhost:5173), créer un compte, créer un groupe. La base SQLite se crée, se migre et se précharge au premier démarrage ; aucun fichier `.env` n'est nécessaire en développement.

`npm install` convient aussi, par exemple pour ajouter une dépendance. Un `package-lock.json` modifié sans ajout ni mise à jour de dépendance n'est pas à committer.

Les parcours navigateur demandent une seule installation par machine :

```bash
npx playwright install chromium webkit
```

## Se repérer dans le dépôt

Monorepo npm workspaces, trois packages :

| Dossier | Contenu |
|---|---|
| `apps/api` | API Fastify 5 + better-sqlite3 : authentification, synchronisation WebSocket. Pas d'étape de build, le code tourne tel quel sous tsx. |
| `apps/web` | Application React 19 + Vite + Tailwind v4, pensée d'abord pour téléphone et tablette. |
| `packages/shared` | **Le moteur de règles D&D 5e** (CA, armes, sorts, repos, forme sauvage…) et les types partagés. Le web et l'API appellent les mêmes fonctions. |
| `data/` | Données initiales (objets, sorts, monstres) au format JSON. |
| `scripts/` | Suites de règles, suite d'intégration API, garde-fous, scripts d'import. |
| `e2e/` | Parcours navigateur Playwright. |
| `site/` | Site de présentation statique (GitHub Pages). |

Par où passer selon la tâche :

| Pour… | Voir |
|---|---|
| Comprendre le projet, ses utilisateurs, ses principes | [PRODUCT.md](PRODUCT.md) |
| Une règle D&D (dégâts, CA, emplacements de sorts…) | `packages/shared/src/index.ts` — une règle ne vit que là, jamais recopiée dans `apps/` |
| Ajouter ou modifier une page, un composant | [apps/web/ARCHITECTURE.md](apps/web/ARCHITECTURE.md), avec sa recette « ajouter une page » |
| Toucher à l'apparence | [apps/web/DESIGN.md](apps/web/DESIGN.md) : chaque décision visuelle y est consignée |
| Une route API, une table, un événement temps réel | [AGENTS.md](AGENTS.md) : conventions « DB migrations », « Queries », « WebSocket sync », puis la section « API routes » |
| Le détail d'une convention et de ses pièges | [AGENTS.md](AGENTS.md) |

Le dossier [`docs/`](docs/) contient deux sortes de documents. Ceux-ci décrivent le fonctionnement actuel : `push-notifications.md`, `transactional-emails.md`, `spell-effects.md`, `tutorial-script.md`, `class-coverage-audit.md`. Tout ce qui s'appelle `*-plan*.md` ou `*-audit*.md` est un plan ou un audit **daté** : utile pour comprendre une décision passée, pas pour connaître l'état du code. Quand un plan et le code se contredisent, le code a raison.

## Les règles qui font échouer la CI

Chaque point ci-dessous est vérifié sur chaque PR par [ci-test.yml](.github/workflows/ci-test.yml) et se lance en local. Plusieurs sont des garde-fous « ratchet » : la situation actuelle sert de référence et ne peut que s'améliorer. Quand un tel garde-fou échoue sur du code neuf, ce n'est pas un faux positif, c'est le signal qu'il faut découper, extraire ou valider.

**Règles du jeu.** Tout ce qui est mécanique D&D vit dans `packages/shared` : le web et l'API appellent les mêmes fonctions, une règle n'est jamais recopiée dans `apps/`. Poids en kilogrammes. Édition SRD 5.1 (2014) uniquement. Les noms officiels français viennent d'AideDD.org et de 5e-drs.fr : on ne traduit jamais soi-même un terme de règle.

**Requêtes SQL.** Dans `apps/api/src/routes/` et `apps/api/src/sync/`, toute requête passe par le constructeur de requêtes Drizzle (`getDrizzle()`). Plus aucun `.prepare(` ni SQL lancé directement : `npm run test-api` échoue s'il en reste un dans ces deux dossiers. Les fragments `` sql`…` `` de Drizzle restent autorisés pour les expressions.

**Validation des entrées.** Toute route en écriture (`app.post`, `patch`, `put`, `delete`), nouvelle ou modifiée, déclare un schéma TypeBox. `npm run check:validation` compte celles qui n'en ont pas : ce nombre ne peut pas remonter.

**Taille et structure.** Un fichier de plus de 700 lignes ne peut pas apparaître (`npm run check:modularity`) : on le découpe. Le code copié-collé, à partir d'une dizaine de lignes significatives, est compté (`npm run check:duplication`) : le total ne peut pas remonter, on l'extrait en helper partagé.

**Textes de l'interface.** L'interface est en français par défaut, en anglais en option. Tout texte visible passe par `t('cle.en.slug')`, avec la clé présente dans **les deux** fichiers `apps/web/src/i18n/locales/fr.json` et `en.json`, y compris les `aria-label`. Une chaîne française écrite en dur dans un composant fait échouer `npm run i18n:ratchet`.

**Apparence.** Le contraste des couleurs est vérifié dans les deux thèmes (`npm run test-theme-contrast`) : une nouvelle paire de couleurs doit respecter les seuils WCAG.

**Style.** oxlint et oxfmt font foi : `npm run lint`, ou `npm run lint:fix` pour corriger automatiquement. Deux espaces, guillemets simples, points-virgules, largeur 100. Tout `<button>` porte un `type` explicite ; tout libellé de formulaire est relié à son champ par `htmlFor` et `id`.

**Schéma de base de données.** La source de vérité est `apps/api/src/db/schema.ts`. Après modification : `npm -w @table-sync/api run db:generate`, puis commiter le fichier SQL généré dans `apps/api/drizzle/` avec `schema.ts`. Les migrations s'appliquent toutes seules au démarrage du serveur.

## Vérifier avant de pousser

C'est la liste de la CI, dans son ordre. Tout doit être vert :

```bash
npm run lint
npm run check:modularity
npm run check:duplication
npm run check:validation
npm run changelog:check -- --check-format --selftest
npm run i18n:ratchet
npm run test-weapon-stats
npm run test-armor-stats
npm run test-skill-stats
npm run test-class-features
npm run test-multiclass-rules
npm run test-coin-rules
npm run test-creation-data
npm run test-theme-contrast
npm run test-webhooks
npm run test-e2e-scope
(cd apps/web && npx tsc -b)
npm run typecheck:api
npm run test-api
```

`npm run test-api` démarre un serveur jetable sur une base neuve : il ne touche ni à la base de développement ni à Docker, et dure environ une minute.

Les parcours navigateur forment un job CI à part :

```bash
npm run test:e2e                                  # les specs dont le périmètre contient un fichier changé
npm run test:e2e:all                              # toute la suite
npm run e2e:scope                                 # ce que jouerait `npm run test:e2e`, sans rien lancer
npx playwright test e2e/inventory.spec.ts         # une seule spec, voir e2e/ pour la liste
```

`npm run test:e2e` lance sa propre pile (API sur 4740, web sur 5175, base `e2e.sqlite` recréée à chaque lancement). Ne pas lancer deux suites en parallèle : les parcours partagent un seul état.

Par défaut, seules jouent les specs dont le périmètre contient un fichier changé : par rapport à `origin/main` en local (modifs non poussées comprises), à la base de la PR ou au dernier commit poussé en CI. Chaque spec déclare ce qu'elle exerce — l'onglet ouvert, la page, la route API — dans `e2e/scope/manifest.ts`, et ce qu'elle importe suit tout seul. Une spec nouvelle doit y avoir son entrée, sinon elle joue à chaque tir : `npm run test-e2e-scope` le vérifie, et refuse aussi un fichier de code qu'aucune spec ne couvre. Quand rien n'a changé dans un périmètre connu, le tir s'arrête sans lancer la pile ; ce qu'il n'a pas joué, il le dit à la fin.

## Journal des modifications

Toute PR qui change ce que voit un utilisateur (interface, règle, donnée, correction) ajoute une entrée **en tête de** [CHANGELOG.json](CHANGELOG.json), avec `"version": null` et `"sha": null`. Le numéro de version n'est pas choisi par l'auteur : il est posé au moment de la publication.

Le lecteur du journal est un joueur à table, pas un développeur. Une entrée tient en une ou quelques puces courtes, en français, qui disent **ce qui a changé pour lui** et non comment c'est implémenté : « L'ordre de l'initiative s'affiche sur la fiche. », jamais « refactor », « API » ou « composant ».

La CI ne regarde que les fichiers de la PR. L'entrée n'est exigée que si la PR touche l'application, c'est-à-dire au moins un fichier sous `apps/`, `packages/` ou `data/`. Une PR qui n'en touche aucun (outillage, CI, documentation, site de présentation, parcours e2e, configuration à la racine) passe sans entrée. Ajouter une entrée à une PR dispensée reste possible.

Le format complet et les exemples sont dans [.github/skills/changelog/SKILL.md](.github/skills/changelog/SKILL.md). Vérifier son entrée avec `npm run changelog:check -- --check-format`.

## Commits et pull requests

**Branche.** Partir de `main`, une branche par sujet. Le nom est libre (`feat/…`, `fix/…`, `chore/…` ou un simple slug).

**Messages de commit.** Type conventionnel, périmètre entre parenthèses, sujet en français : `feat(web): …`, `fix(api): …`, `fix(combat): …`, `chore(deps): …`, `docs: …`. Les PR sont fusionnées en squash : **le titre de la PR devient le sujet du commit** et suit la même forme.

**Ouvrir la PR.** Un modèle de description se charge tout seul et reprend la liste des vérifications. Le remplir, en particulier la ligne du journal des modifications.

**Après l'ouverture.**

- La CI lance deux jobs : `validate` (tout ce qui précède) et `e2e`.
- Un relecteur automatique, CodeRabbit, commente les PR en français. Lui répondre : appliquer ce qui est juste, expliquer ce qui ne l'est pas.
- Le mainteneur relit et fusionne.

**Respect.** Les issues, les pull requests et les discussions suivent le [Code de conduite](.github/CODE_OF_CONDUCT.md). Un comportement abusif se signale en ouvrant une [discussion](https://github.com/WazoAkaRapace/table-sync/discussions).

**Publication.** Fusionner une PR ne publie rien. Les versions sortent quand le mainteneur pose un tag ; rien n'est à faire de ce côté.

## Licence

Le code est publié sous [licence MIT](LICENSE). En ouvrant une pull request, on accepte que ses contributions soient placées sous cette même licence.

Les données du jeu (objets, sorts, monstres, capacités de classe et leurs traductions) ne sont pas couvertes par cette licence : elles restent la propriété de leurs auteurs. Les sources et les attributions sont détaillées dans [CREDITS.md](CREDITS.md). Une contribution qui ajoute ou modifie du contenu de jeu suit le même régime.

## Signaler un bug ou proposer une idée

Ouvrir une [issue](https://github.com/WazoAkaRapace/table-sync/issues) : un modèle guide la saisie. Pour un bug, trois informations évitent un aller-retour : le navigateur et l'appareil (l'application sert surtout sur tablette et téléphone, y compris d'anciens), les étapes pour reproduire, ce qui s'est passé et ce qui était attendu. L'application sert aussi pendant que la partie se joue : préciser si plusieurs écrans étaient connectés au même groupe.

## Signaler une faille de sécurité

Ouvrir une [discussion](https://github.com/WazoAkaRapace/table-sync/discussions) en décrivant le problème et, si possible, les étapes pour le reproduire. Le détail est dans [SECURITY.md](.github/SECURITY.md).
