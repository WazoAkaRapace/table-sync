/**
 * Lanceur E2E périmétré — `npm run test:e2e`.
 *
 * Le périmètre vit dans e2e/scope/ et s'applique à TOUTE invocation de
 * Playwright (c'est la config qui écarte — `npx playwright test` compris). Ce
 * lanceur n'ajoute que trois choses autour :
 *  — `--scope` : imprime la sélection et sort. Amorce du job CI (il saute
 *    l'installation des navigateurs quand aucune spec n'est à jouer) et
 *    « que jouerait mon tir ? » sans rien lancer ;
 *  — un tir périmétré qui ne sélectionne RIEN sort en 0 SANS lancer Playwright
 *    (qui répondrait « No tests found », code 1) — docs, site, journal seuls
 *    changés ;
 *  — `--all` : la suite entière (E2E_SCOPE=all), alias npm run test:e2e:all.
 *
 * Tout le reste est transmis tel quel à `playwright test` :
 *   npm run test:e2e -- --list                    # ce que le périmètre jouerait
 *   npm run test:e2e -- --grep "fin de tour"
 *   npm run test:e2e -- e2e/spells.spec.ts        # cible explicite : périmètre contourné
 */
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeScope, resolveScope } from '../e2e/scope/resolve.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Options du lanceur — tout le reste va à Playwright. */
const OWN_FLAGS = new Set(['--scope', '--all']);

function main(): number {
  const argv = process.argv.slice(2);
  const scopeOnly = argv.includes('--scope');
  const env = { ...process.env };
  if (argv.includes('--all')) env.E2E_SCOPE = 'all';
  const forwarded = argv.filter((token) => !OWN_FLAGS.has(token));

  // Même lecture que la config : ['test', …] = la ligne de commande Playwright.
  const scope = resolveScope({ root: REPO_ROOT, env, argv: ['test', ...forwarded] });
  const { selection } = scope;

  if (scopeOnly) {
    console.log(describeScope(scope));
    const count = selection.mode === 'full' ? scope.total : selection.selected.length;
    console.log(`E2E_SCOPE count=${count} total=${scope.total}`);
    return 0;
  }

  // Rien à jouer : on n'amorce pas la stack pour un « No tests found ».
  if (selection.mode === 'scoped' && selection.selected.length === 0) {
    console.log(`\n${describeScope(scope)}\n`);
    console.log('Rien à jouer — suite entière : npm run test:e2e:all\n');
    return 0;
  }

  // Silencieux : la config de Playwright imprime le périmètre en tête de tir.
  const cli = join(REPO_ROOT, 'node_modules', 'playwright', 'cli.js');
  const run = spawnSync(process.execPath, [cli, 'test', ...forwarded], {
    stdio: 'inherit',
    env,
    cwd: REPO_ROOT,
  });
  return run.status ?? 1;
}

process.exit(main());
