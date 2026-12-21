/**
 * Suite E2E navigateur (Playwright) — même contrat que npm run screenshots :
 * une stack jetable entièrement isolée (API tsx + SQLite neuf, vite dev avec
 * proxy /api + /ws), jamais les bases dev ni Docker.
 *
 * - L'API s'auto-migre et sème le catalogue AVANT d'écouter : /api/health
 *   vert dans webServer.url ⇒ catalogue prêt, le globalSetup peut seeder.
 * - Base neuve à CHAQUE lancement (contrat du globalSetup, qui suppose un
 *   état vierge) : on supprime e2e.sqlite ici, avant tout démarrage.
 * - workers: 1 — chaque process Playwright joue la suite en ordre : le groupe
 *   seedé est un état partagé dont les specs attendent l'ordre. Pour aller plus
 *   vite sans y toucher, `npm run test:e2e` lance DEUX couloirs, un process
 *   chacun, sur la même stack (scripts/run-e2e.ts et e2e/stack.ts) : l'écran de
 *   table d'un côté (son propre groupe — `TS_E2E_LANE=table`, stack dite
 *   « externe »), tout le reste de l'autre.
 * - Périmètre (e2e/scope/) : `testIgnore` écarte les specs dont le périmètre
 *   déclaré ne contient aucun fichier changé — la stack ne boot que pour ce
 *   qu'il y a à jouer (voir le bloc « Périmètre » plus bas).
 */
import { defineConfig } from 'playwright/test';
import { WEB_BASE } from './e2e/env';
import { E2E_SERVERS, TABLE_SCREEN_SPEC, type Lane, laneOf, resetStackFiles } from './e2e/stack';
import { describeScope, isMainProcess, resolveScopeOnce, testIgnoreOf } from './e2e/scope/resolve';

// Couloir et stack : voir e2e/stack.ts. En stack « externe » (deux couloirs),
// c'est le lanceur qui a vidé la base et qui démarre les serveurs.
const lane: Lane = laneOf();
const externalStack = process.env.TS_E2E_EXTERNAL_STACK === '1';
// ⚠ Nettoyage garde-fou : Playwright ré-importe ce module dans CHAQUE worker —
// une seule fois, dans le process principal (voir resetStackFiles).
if (isMainProcess && !externalStack) resetStackFiles();

// Périmètre (e2e/scope/) : ne jouent que les specs dont le périmètre contient
// un fichier changé (branche vs origin/main en local, PR vs sa base et
// poussée vs son « before » en CI). Le défaut est TOUJOURS la suite entière
// (spec hors manifeste, fichier inconnu, déclencheur global) ; une cible
// explicite sur la ligne de commande (« npx playwright test e2e/x.spec.ts »,
// --grep, --ui, --debug) court-circuite le périmètre. Le process principal
// calcule UNE fois, les workers relisent (TS_E2E_SCOPE) — même garde que le
// rmSync ci-dessus.
const scope = resolveScopeOnce();
if (isMainProcess) console.log(`\n${describeScope(scope)}\n`);

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  testIgnore: testIgnoreOf(scope.selection),
  // Le couloir « table » ne sème rien : il attend le seed du couloir principal.
  globalSetup: lane === 'table' ? './e2e/table-global-setup.ts' : './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Une stack, une base, UN worker par process : pas de parallélisme DANS un
  // couloir — le groupe seedé est un état partagé dont les specs attendent
  // l'ordre. (`fullyParallel: false` : les tests d'un fichier restent enfilés.)
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 1,
  // Un reporter personnalisé se donne par CHEMIN (tuple [nom, argument]) :
  // Playwright refuse une instance dans ce tableau. Le rappel du périmètre
  // vient en dernier — après la ligne « N passed ».
  reporter: [['list'], ['html', { open: 'never' }], ['./e2e/scope/reporter.ts']],
  use: {
    baseURL: WEB_BASE,
    // Mobile-first : même viewport 390×844 que l'outil de captures.
    viewport: { width: 390, height: 844 },
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'on-first-retry',
  },
  // Chromium joue TOUTE la suite ; WebKit — le moteur des iPad/Safari de la
  // table, là où les bugs de rendu se cachent — rejoue le sous-ensemble
  // « @smoke » : specs LECTURE SEULE, sûres de repasser après la passe Chromium
  // (les specs qui attendent un état seedé intact — combat « en attente » par
  // ex. — ne passent qu'une fois par base). Tagger un titre de test « @smoke »
  // l'ajoute au balayage WebKit.
  //
  // En deux couloirs (`TS_E2E_LANE`), chacun prend SA part de la suite — même
  // projet « chromium » des deux côtés, même viewport, mêmes options : seule
  // la sélection change.
  projects:
    lane === 'table'
      ? [{ name: 'chromium', testMatch: TABLE_SCREEN_SPEC }]
      : lane === 'main'
        ? [
            { name: 'chromium', testIgnore: TABLE_SCREEN_SPEC },
            { name: 'webkit', grep: /@smoke/, testIgnore: TABLE_SCREEN_SPEC },
          ]
        : [{ name: 'chromium' }, { name: 'webkit', grep: /@smoke/ }],
  // Stack externe (deux couloirs) : déjà démarrée par le lanceur.
  webServer: externalStack
    ? []
    : E2E_SERVERS.map((server) => ({
        command: server.command,
        url: server.url,
        timeout: server.timeoutMs,
        reuseExistingServer: false,
        cwd: server.cwd,
        env: server.env,
      })),
});
