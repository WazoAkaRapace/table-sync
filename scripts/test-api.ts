/**
 * API data-query test suite + raw-SQL gate.
 * Run: npm run test-api
 *
 * Boots a throwaway API server (fresh SQLite in a temp dir), runs the
 * domain modules sequentially, then verifies that ZERO .prepare(...) sites
 * remain in apps/api/src/routes/** and src/sync/** — the raw-SQL → Drizzle
 * migration completed 2026-08; every route query now goes through the
 * query builder on the shared better-sqlite3 connection. Any new raw site
 * is a regression. Exit non-zero on any failure.
 */
import { computeCoverage } from './api-tests/coverage.ts';
import {
  buildFixtures,
  type Fixtures,
  type ServerHandle,
  startServer,
} from './api-tests/harness.ts';
import { run as artificier } from './api-tests/mod-artificier.ts';
import { run as authParties } from './api-tests/mod-auth-parties.ts';
import { run as characterAccess } from './api-tests/mod-character-access.ts';
import { run as authRefresh } from './api-tests/mod-auth-refresh.ts';
import { run as campaign } from './api-tests/mod-carnet.ts';
import { run as campaignCalendar } from './api-tests/mod-campaign-calendar.ts';
import { run as characters } from './api-tests/mod-characters.ts';
import { run as coinTransfer } from './api-tests/mod-coin-transfer.ts';
import { run as combat } from './api-tests/mod-combat.ts';
import { run as combatTurn } from './api-tests/mod-combat-turn.ts';
import { run as combatAudit } from './api-tests/mod-combat-audit.ts';
import { run as containerTransfer } from './api-tests/mod-container-transfer.ts';
import { run as email } from './api-tests/mod-email.ts';
import { run as errorHandler } from './api-tests/mod-error-handler.ts';
import { run as fullSession } from './api-tests/mod-full-session.ts';
import { run as featuresNotes } from './api-tests/mod-features-notes.ts';
import { run as gma } from './api-tests/mod-gma.ts';
import { run as heartbeat } from './api-tests/mod-heartbeat.ts';
import { run as inventory } from './api-tests/mod-inventory.ts';
import { run as issues143148 } from './api-tests/mod-issues-143-148.ts';
import { run as itemAnnotations } from './api-tests/mod-item-annotations.ts';
import { run as itemImages } from './api-tests/mod-item-images.ts';
import { run as items } from './api-tests/mod-items.ts';
import { run as messages } from './api-tests/mod-messages.ts';
import { run as moveMerge } from './api-tests/mod-move-merge.ts';
import { run as multiclass } from './api-tests/mod-multiclass.ts';
import { run as npcsMonsters } from './api-tests/mod-npcs-monsters.ts';
import { run as push } from './api-tests/mod-push.ts';
import { run as rage } from './api-tests/mod-rage.ts';
import { run as spells } from './api-tests/mod-spells.ts';
import { run as spellEffects } from './api-tests/mod-spell-effects.ts';
import { run as syncStress } from './api-tests/mod-sync-stress.ts';
import { run as syncWs } from './api-tests/mod-sync-ws.ts';
import { run as validation } from './api-tests/mod-validation.ts';
import { run as webhooks } from './api-tests/mod-webhooks.ts';
import { run as wildshapeRest } from './api-tests/mod-wildshape-rest.ts';

const MODULES: Array<{
  name: string;
  run: (base: string, fx: Fixtures, srv: ServerHandle) => Promise<void>;
}> = [
  { name: 'auth + parties', run: authParties },
  { name: 'jetons de rafraîchissement', run: authRefresh },
  { name: 'characters', run: characters },
  { name: 'items', run: items },
  { name: 'inventory + locations', run: inventory },
  { name: 'déplacement + fusion (bug 2026-10)', run: moveMerge },
  { name: 'transfert de bourse (#160)', run: coinTransfer },
  { name: 'item images', run: itemImages },
  { name: 'item annotations', run: itemAnnotations },
  { name: 'gm assistant', run: gma },
  { name: 'spells', run: spells },
  { name: 'effets de sort (CA)', run: spellEffects },
  { name: 'features + notes', run: featuresNotes },
  { name: 'npcs + monsters', run: npcsMonsters },
  { name: 'carnet du MD', run: campaign },
  { name: 'calendrier partagé (#159)', run: campaignCalendar },
  { name: 'combat', run: combat },
  { name: 'transfert de conteneur (#161)', run: containerTransfer },
  { name: 'correspondance secrète', run: messages },
  { name: 'multiclassage', run: multiclass },
  { name: 'wild shape + rests', run: wildshapeRest },
  { name: 'état Rage du barbare (#189)', run: rage },
  { name: 'artificier — sorts, spécialité et imprégnations', run: artificier },
  { name: 'issues #143–#148', run: issues143148 },
  { name: 'combat — correctifs audit 2026-10-30', run: combatAudit },
  { name: 'combat — le tour suit son combattant', run: combatTurn },
  { name: 'websocket sync', run: syncWs },
  { name: 'stress websocket', run: syncStress },
  { name: 'heartbeat websocket', run: heartbeat },
  { name: 'push notifications', run: push },
  { name: 'emails transactionnels', run: email },
  { name: 'webhooks de table', run: webhooks },
  { name: 'gestionnaire d’erreurs global', run: errorHandler },
  { name: 'validation typebox (schémas + 400 i18n)', run: validation },
  { name: 'accès personnage (préambule partagé)', run: characterAccess },
  { name: 'full-session — une partie du début à la fin', run: fullSession },
];

async function main(): Promise<void> {
  console.log('[test-api] booting throwaway API server…');
  // WS_HEARTBEAT_MS=0 : les modules websocket sync/stress exigent un canal
  // totalement muet au repos (zéro trame ping/pong) — le heartbeat est épinglé
  // par mod-heartbeat.ts sur SA PROPRE instance à balayage rapide.
  const srv = await startServer({ extraEnv: { WS_HEARTBEAT_MS: '0' } });
  let exitCode = 0;
  try {
    console.log('[test-api] building fixtures…');
    const fx = await buildFixtures(srv.base);

    const only = process.env.TEST_ONLY;
    const mods = only ? MODULES.filter((m) => new RegExp(only, 'i').test(m.name)) : MODULES;
    for (const mod of mods) {
      const started = Date.now();
      try {
        await mod.run(srv.base, fx, srv);
        console.log(`  ✓ ${mod.name} (${Date.now() - started} ms)`);
      } catch (err) {
        exitCode = 1;
        console.log(`  ✗ ${mod.name} — ${(err as Error).message}`);
      }
    }

    // Gate BEFORE stop() — the harness deletes the temp dir (trace) on stop.
    const cov = computeCoverage(srv.tracePath);
    console.log(`\n[test-api] raw SQL sites in routes/ + sync/: ${cov.totalSites} (must be 0)`);
    if (cov.totalSites > 0) {
      console.log('  raw .prepare( is forbidden there — use the Drizzle query builder:');
      for (const site of cov.sites) {
        console.log(`    - ${site.file}:${site.line} [${site.kind}] "${site.sql.slice(0, 70)}"`);
      }
      exitCode = 1;
    }
  } finally {
    await srv.stop();
  }

  console.log(exitCode === 0 ? '\n[test-api] ALL GREEN' : '\n[test-api] FAILURES — see above');
  process.exit(exitCode);
}

main();
