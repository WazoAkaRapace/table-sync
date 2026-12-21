<!-- Décrire ce que change cette PR et pourquoi. Le détail des règles : https://github.com/WazoAkaRapace/table-sync/blob/main/CONTRIBUTING.md -->

## Ce que change cette PR

<!-- En une ou deux phrases : ce que voit l'utilisateur, ce qui motive le changement. Lier l'issue concernée, par exemple « Corrige #123 ». -->

## Type de changement

- [ ] Correction de bug
- [ ] Nouvelle fonctionnalité
- [ ] Modification visible de l'interface
- [ ] Règles ou données D&D
- [ ] Documentation
- [ ] Outillage, dépendances, maintenance (rien de visible pour l'utilisateur)

## Vérifications

<!-- La liste complète et son ordre : https://github.com/WazoAkaRapace/table-sync/blob/main/CONTRIBUTING.md#vérifier-avant-de-pousser -->

- [ ] `npm run lint` est vert
- [ ] Les garde-fous sont verts : `npm run check:modularity`, `check:duplication`, `check:validation`, `i18n:ratchet`
- [ ] Les suites de règles touchées sont vertes (`npm run test-weapon-stats`, etc.)
- [ ] Le typage est vert : `npm run typecheck:api` et `cd apps/web && npx tsc -b`
- [ ] `npm run test-api` est vert
- [ ] `npm run test:e2e` est vert (au moins la spec du parcours modifié)

## Selon le cas

- [ ] Un texte de l'interface a été ajouté ou modifié : la clé existe dans `fr.json` **et** `en.json`
- [ ] Un parcours e2e est ajouté, ou un fichier de code fait son apparition : `npm run test-e2e-scope` est vert (la spec a son entrée dans `e2e/scope/manifest.ts`)
- [ ] Une route en écriture a été ajoutée ou modifiée : elle déclare son schéma TypeBox
- [ ] Le comportement de l'API a changé : le module de `scripts/api-tests/` qui le couvre est ajouté ou mis à jour
- [ ] Le schéma de base de données a changé : la migration est générée (`npm -w @table-sync/api run db:generate`) et commitée avec `schema.ts`
- [ ] L'apparence a changé : une capture avant/après est jointe, sur téléphone et sur grand écran si la mise en page bouge
- [ ] Une décision visuelle a été prise ou modifiée : `apps/web/DESIGN.md` est à jour

## Journal des modifications

<!-- Règles : https://github.com/WazoAkaRapace/table-sync/blob/main/.github/skills/changelog/SKILL.md -->

- [ ] Cette PR touche l'application (`apps/`, `packages/`, `data/`) : une entrée `"version": null` est ajoutée en tête de `CHANGELOG.json`
- [ ] Cette PR ne touche pas l'application : aucun fichier sous `apps/`, `packages/` ou `data/`, l'entrée de journal n'est pas requise
