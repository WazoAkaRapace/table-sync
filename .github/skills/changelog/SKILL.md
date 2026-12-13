---
name: changelog
description: Use when committing or opening a PR on table-sync. Every user-facing change requires a CHANGELOG.json entry — version stays null; the release tag assigns it.
---

# Journal des modifications (CHANGELOG.json)

Chaque PR qui change ce que voit un utilisateur (UI, règles, données,
corrections) DOIT ajouter une entrée dans `CHANGELOG.json` à la racine du
repo, **avant d'ouvrir la PR**. La CI du workflow `validate` rejette la PR
sans elle. Elle juge sur la liste des fichiers de la PR, jamais sur son
titre : voir « Périmètre du gate » ci-dessous.

**La version n'est plus choisie par l'auteur** : pose `"version": null`.
Les releases sont pilotées par TAG — quand on veut sortir, on pousse
`git tag vYYYY.MM.DD && git push origin vYYYY.MM.DD` : le workflow
`Release (tag)` versionne TOUTES les entrées en attente (suffixes -2, -3…
automatiques si besoin), les stamp du sha, crée la release GitHub et
dispatche le build des images. Merger une PR ne release RIEN ; tagger
release tout ce qui a été mergé.

## Format

`CHANGELOG.json` = tableau JSON, ordre **antichronologique** (nouveau en tête) :

```json
[
  {
    "version": null,
    "sha": null,
    "date": "2026-10-30",
    "title": "journal des modifications",
    "items": [
      "L'application affiche les nouveautés après chaque mise à jour.",
      "Le journal complet est disponible dans Mon compte."
    ]
  }
]
```

### Règles de rédaction

- `version` : **`null`** — le workflow release du tag pose le calver
  `YYYY.MM.DD` (+ suffixes automatiques si plusieurs entrées le même jour).
- `sha` : `null` toujours — le workflow release le pose au tag.
- `date` : ISO `YYYY-MM-DD` (jour de l'entrée).
- `title` : 2-5 mots, minuscules, sans verbe — une étiquette
  (« pastilles lisibles », « rail d'initiative »).
- `items` : **une puce courte par fonctionnalité**, en français :
  - UNE fonctionnalité = UNE puce — jamais plusieurs puces pour décrire le
    même changement, et la puce reste COURTE (une ligne, ~12 mots) :
    « L'animation de l'ordre d'initiative à la fin du tour est corrigée. »
  - décris CE QUI A ÉTÉ FAIT, jamais COMMENT c'est fait : une correction
    se formule « <la chose cassée> est corrigée », une nouveauté
    « <la chose nouvelle> arrive » — pas le détail du comportement ni le
    mécanisme (« est corrigée », pas « s'anime en trois temps qui… »).
  - CENTRÉE JOUEUR : la chose décrite est celle que la personne à table
    voit ou obtient (« l'ordre d'initiative », pas « le FLIP du rail »).
  - sujet + verbe + point final. « L'ordre du combat s'affiche sur la fiche. »
  - présent de l'indicatif, tutoiement implicite (pas de « vous »).
  - **sans jargon technique** : jamais « refactor », « API », « token »,
    « state », « composant », « migration » — le lecteur est un joueur à
    table, pas un développeur. Décris l'EFFET : « L'application démarre
    plus vite. » et non « Le bundle est splité ».

### Périmètre du gate (ce que la CI exige vraiment)

Une entrée est exigée dès qu'**au moins un fichier livré** de la PR se
trouve sous `apps/`, `packages/` ou `data/` : le code des deux apps, le
moteur de règles partagé, les données du jeu. Une PR qui n'en contient aucun
passe sans entrée — outillage (`scripts/`, `e2e/`), CI (`.github/`),
documentation (`docs/`, `README.md`, `AGENTS.md`, `CONTRIBUTING.md`… y
compris la documentation Markdown qui vit dans une app :
`apps/web/ARCHITECTURE.md`, `apps/web/DESIGN.md`), site de présentation
(`site/`), configuration et dépendances à la racine (`package.json`,
`package-lock.json`, Dockerfiles, `nginx.conf`). La règle se lit : « la PR
touche-t-elle ce que la table voit ? »

Sont aussi exemptés les commits du bot (`changelog:`,
`changelog-release:`, `[skip ci]` — versionnement par tag, création de
release).

Rien n'interdit d'ajouter une entrée à une PR exemptée : le gate est un
plancher, pas un plafond. Une liste de fichiers illisible ou vide n'exempte
rien.

### Continuité des numéros (gate automatique)

Par jour (préfixe calver), les versions forment une séquence COMPLÈTE :
base (calver nu), puis `-2`, `-3`… — **jamais `-1`, jamais de trou**, la base
du jour est obligatoire, et un jour refermé ne réapparaît pas plus bas dans
le fichier. Vérifié à deux endroits : `--check-format` (chaque PR) et un
auto-contrôle dans `release-tag.ts` APRÈS assignation du lot (un stamp qui
créerait un trou fait échouer la release avant d'écrire).

### Deux séquences distinctes : TAG vs VERSION (leçon 2026-11-07)

Le nom du TAG compte les **releases** du jour (`v2026.11.07-2` = deuxième
release du jour) ; les suffixes d'entrées comptent les **versions** du jour
(`2026.11.07-4` = quatrième entrée). Les deux divergent dès qu'un lot porte
plusieurs entrées — le TITRE de la release GitHub et l'`APP_VERSION` du build
portent donc la **version la plus haute du lot** (sortie `LOT_VERSION=` de
`release-tag.ts`), jamais le nom du tag : la version affichée dans
« Mon compte » désigne toujours une vraie entrée du journal.

## Commandes

```bash
# valider le format + l'ordre (toujours avant de pousser)
npm run changelog:check -- --check-format

# valider qu'une entrée en attente existe (mode CI, PR) — exigée seulement si
# la PR touche apps/, packages/ ou data/ ; liste des fichiers : env PR_FILES
# en CI, le commit HEAD sinon
npm run changelog:check -- --check-pending

# auto-test interne (fixtures)
npm run changelog:check -- --selftest
```

## Workflow d'une PR

1. Code + tests.
2. Si la PR touche `apps/`, `packages/` ou `data/` : ajoute l'entrée EN TÊTE
   de `CHANGELOG.json` — `version: null`, `sha: null`, la date du jour.
3. `npm run changelog:check -- --check-format` → vert.
4. Pousse, ouvre la PR. La CI vérifie la présence d'une entrée en attente.
5. Au merge : RIEN ne sort — le code s'accumule sur main.

## Workflow d'une release

```
git tag v2026.11.01 && git push origin v2026.11.01
```

Le workflow `Release (tag)` fait tout : versionne le lot d'entrées en
attente (calver de la date du TAG ; si le jour a déjà des versions, le lot
démarre au premier suffixe libre), stamp les sha, committe et pousse main,
crée la release GitHub (notes = une section par entrée), dispatche le build
d'images avec `APP_VERSION=<calver>`. Les joueurs voient la version lisible
dans « Mon compte » et le popup de nouveautés au chargement suivant.
Ensuite : redeploiement Arcane (skill docker-management-arcane) puis
`version.json` en prod comme preuve.

Si le tag part avant que la CI des PR mergées soit verte, la release embarque
quand même — on tague donc sur un main validé.
