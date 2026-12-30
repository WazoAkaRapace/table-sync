<div align="center">

<img src="docs/logo.png" width="140" alt="Table Sync" />

# Table Sync

**Le compagnon de campagne partagé, pour le MD et les joueurs.**

[![Validate](https://github.com/WazoAkaRapace/table-sync/actions/workflows/ci-test.yml/badge.svg)](https://github.com/WazoAkaRapace/table-sync/actions/workflows/ci-test.yml)
[🌐 Site de présentation](https://wazoakarapace.github.io/table-sync/)

</div>

Application web mobile-first de fiche de personnage, d'inventaire et de combat pour D&D 5e. Pensée en français (l'interface se règle aussi en anglais), poids en kilogrammes, moteur de règles SRD 5.1 complet — et une synchronisation temps réel : chaque joueur sur son écran, le MD sur le sien, tout le monde voit la même partie. Pensée pour la table (PWA installable, téléphone et tablette).

La fiche de personnage — ici sur tablette, avec le dock de navigation et l'indicateur « À toi de jouer ! » :

![Fiche de personnage sur tablette](docs/screenshots/23-fiche-tablette.png)

Et quand la salle est tamisée, le même grimoire s'ouvre **à la lueur de la bougie** — fiche du joueur et traqueur du MD, un seul monde à deux lumières (choix dans *Mon compte → Apparence*, ou suivi du système) :

<p>
  <img src="docs/screenshots/32-bougie-fiche.png" width="280" alt="Fiche de personnage en mode bougie" />
  <img src="docs/screenshots/33-bougie-traqueur.png" width="560" alt="Traqueur de combat du MD en mode bougie" />
</p>

## Fonctionnalités

- **Fiche de personnage** — PV, dés de vie, états avec durées, épuisement, concentration, repos court/long, ressources de classe, forme sauvage du Druide
- **Moteur de règles SRD 5.1** — CA, armes et attaques calculées, sorts avec incantation supérieure, sorts toujours préparés, multiclassage complet, expertise — partagé par le web et l'API
- **Inventaire** — 649 objets du catalogue, encombrance en kg, conteneurs et montures, bourse avec rendu de monnaie automatique
- **Sorts** — 490 sorts en français (SRD + Xanathar/Tasha/Fizban), traqueur d'emplacements par classe
- **Contenus personnalisés** — objets et armes créés par la table (dégâts et attaque calculés par le moteur), sorts et monstres du MD, armures des joueurs
- **Traqueur de combat (MD)** — 1061 monstres, initiative saisie par les joueurs depuis leur écran, états qui expirent en fin de tour, PV synchronisés dans les deux sens entre traqueur et fiche
- **Correspondance secrète MD ↔ joueur** — un fil par personnage, notifications Web Push hors app
- **Webhooks de table (MD)** — chaque événement du combat prévient un système extérieur (lumières, son, Home Assistant…) par un POST JSON signé ; seules les destinations autorisées par l'hébergeur sont appelées
- **PWA** — installable, mises à jour versionnées avec bandeau de rechargement
- **Visite guidée intégrée** — chaque onglet s'explique au premier passage, rejouable à volonté

Chaque fonctionnalité est présentée en détail, avec captures d'écran, sur [le site de présentation](https://wazoakarapace.github.io/table-sync/).

Navigateurs minimum : Safari/iPadOS 16.4, Chrome/Edge 111, Firefox 128 (imposés par la feuille de style Tailwind v4 ; un écran d'avertissement remplace l'app au-delà).

## Démarrage

Prérequis : **Node.js ≥ 22.14** et npm (la CI et les images Docker tournent sous Node 26). Docker pour l'auto-hébergement.

### Développement

```bash
npm ci         # dépendances (workspaces npm), exactement telles que verrouillées
npm run dev    # API sur :4000 + Web sur :5173
```

Ouvrir [http://localhost:5173](http://localhost:5173), créer un compte, puis créer un groupe et inviter les joueurs avec le code. Le proxy Vite fait passer `/api` et `/ws` vers l'API — rien d'autre à configurer.

La base SQLite (`data/db/`) est créée, migrée et préchargée automatiquement au premier démarrage : 649 objets, 490 sorts, 1061 monstres.

### Production (Docker)

Les images sont préconstruites sur GHCR par la CI :

```bash
cp .env.example .env   # au minimum : JWT_SECRET
docker compose -f docker-compose.prod.yml up -d
```

Le web (port 8080) sert le front et proxifie `/api` + `/ws` vers l'API — le port API n'est pas publié. Les volumes `db-data` (base) et `image-data` (illustrations) survivent aux mises à jour ; pour appliquer une nouvelle version : `docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d`.

Pour construire les images localement plutôt : `docker compose up --build` (API :4010, Web :8080).

## Configuration

Toutes les variables sont dans [.env.example](.env.example). En production, seule `JWT_SECRET` est obligatoire (le compose refuse de démarrer sans) ; tout le reste s'éteint proprement quand il est absent.

| Variable | Rôle |
|---|---|
| `JWT_SECRET` | Signature des sessions — **obligatoire en production** |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Notifications Web Push (les trois ensemble, sinon désactivées) — générer une fois avec `npm run vapid-keys`, ne jamais les régénérer |
| `MAILJET_API_KEY` / `MAILJET_API_SECRET` / `EMAIL_FROM_ADDRESS` / `EMAIL_FROM_NAME` | E-mails transactionnels (réinitialisation de mot de passe, vérification d'adresse) — sinon désactivés |
| `APP_URL` | Origine publique pour les liens des e-mails (défaut : en-tête `Origin`) |
| `WEBHOOK_ALLOWED_ORIGINS` | Webhooks de table : les origines (`http(s)://hôte[:port]`, séparées par des virgules) que l'API peut appeler pour prévenir lumières et son à chaque événement du combat — absentes, la page Webhooks du MD reste fermée |
| `WEBHOOK_TIMEOUT_MS` | Délai d'un envoi de webhook (défaut : 5000) |
| `TRUST_PROXY` | Clés du rate limiter sur `X-Real-IP` — seulement derrière un proxy de confiance |

Détails : [docs/push-notifications.md](docs/push-notifications.md), [docs/transactional-emails.md](docs/transactional-emails.md), [docs/webhooks.md](docs/webhooks.md).

## Architecture

Monorepo npm workspaces :

- `apps/api` — Fastify 5 + better-sqlite3, auth JWT, WebSocket `/ws`, migrations Drizzle appliquées au démarrage
- `apps/web` — React 19 + Vite + Tailwind v4, PWA, mobile-first
- `packages/shared` — **moteur de règles SRD** (CA, armes, sorts, forme sauvage, repos…) + types partagés — le web et l'API appellent les mêmes fonctions, les règles ne sont jamais dupliquées
- `data/` — seeds JSON + base SQLite
- `site/` — site de présentation statique (GitHub Pages)

## Développement

Qualité : [oxlint](https://oxc.rs) + [oxfmt](https://oxc.rs) assurent lint et format (`npm run lint`, `npm run lint:fix`).

| Commande | Ce que ça teste |
|---|---|
| `npm run test-weapon-stats` / `test-armor-stats` / `test-skill-stats` / `test-class-features` / `test-multiclass-rules` / `test-coin-rules` / `test-creation-data` | Suites de règles du moteur SRD |
| `npm run test-api` | Intégration API complète (serveur jetable + base neuve) avec un garde-fou « zéro SQL brut » |
| `npm run test-theme-contrast` | Contraste WCAG des paires réelles des deux thèmes |
| `npm run test-webhooks` | Webhooks de table : destinations autorisées (SSRF), signature HMAC, règles de file, libellés des événements |
| `npm run typecheck:api` · `cd apps/web && npx tsc -b` | Typage (0 erreur des deux côtés) |
| `npm run check:modularity` / `check:duplication` / `check:validation` / `i18n:ratchet` | Gardes-fous « ratchet » : la référence ne peut que s'améliorer |
| `npm run test:e2e` | Parcours navigateur Playwright — seules les specs dont le périmètre contient un fichier changé (`npm run test:e2e:all` pour toute la suite ; stack jetable dédiée ; `npx playwright install chromium webkit` une fois par machine) |

À chaque PR et push sur `main`, la CI ([ci-test.yml](.github/workflows/ci-test.yml)) enchaîne lint, typecheck, suites de règles et `test-api`, avec la suite E2E en job parallèle — périmétrée elle aussi : n'y jouent que les specs touchées par les fichiers changés, la suite entière dès que le périmètre ne peut pas être établi. Une PR qui change ce que voit l'utilisateur ajoute une entrée dans [CHANGELOG.json](CHANGELOG.json).

Envie de contribuer ? Le parcours complet — environnement, vérifications à lancer avant de pousser, journal des modifications, convention des commits et des PR — est dans [CONTRIBUTING.md](CONTRIBUTING.md). Pour se repérer dans le code : [AGENTS.md](AGENTS.md) (conventions détaillées, sous-systèmes, pièges) et [apps/web/ARCHITECTURE.md](apps/web/ARCHITECTURE.md) (où vit quoi dans le frontend).

## Licence

Le code de Table Sync est publié sous [licence MIT](LICENSE). Les données du jeu (objets, sorts, monstres, capacités de classe et leurs traductions) ne sont pas couvertes par cette licence : elles restent la propriété de leurs auteurs. Les sources et les attributions sont détaillées dans [CREDITS.md](CREDITS.md).

## Données & crédits

Une partie du catalogue provient du *System Reference Document 5.1*, publié sous licence Creative Commons Attribution 4.0 International (CC-BY-4.0), qui exige la mention suivante :

> This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

Les traductions françaises viennent de [5e-drs.fr](https://5e-drs.fr) et [AideDD.org](https://www.aidedd.org) ; les données d'objets ont été importées du dépôt [5e-bits/5e-database](https://github.com/5e-bits/5e-database).
