/**
 * La stack jetable des tests E2E — définie UNE fois, pour deux chefs d'orchestre :
 *  — `playwright.config.ts` (`webServer`) quand un seul process Playwright joue
 *    la suite (défaut, cible explicite, `--list`…) ;
 *  — `scripts/run-e2e.ts` quand deux COULOIRS jouent en parallèle sur la même
 *    stack : elle doit leur survivre, c'est donc le lanceur qui la démarre et
 *    qui l'arrête (la config la dit « externe » : `TS_E2E_EXTERNAL_STACK=1`).
 *
 * Un couloir = un process Playwright à UN worker. Le couloir « table » ne joue
 * que la spec de l'écran de table, sur le second groupe du seed
 * (`tableSeed()`, fixtures.ts) ; le couloir « main » joue tout le reste, dans
 * l'ordre. Rien ne se partage entre les deux hors la stack : pas de verrou, pas
 * d'ordre à défendre.
 */
import { rmSync } from 'node:fs';
import path from 'node:path';
import { API_BASE, E2E_API_PORT, E2E_WEB_PORT, WEB_BASE, WEBHOOK_ORIGIN } from './env';

/** La spec de l'écran de table — un tiers du temps de la suite, groupe dédié. */
export const TABLE_SCREEN_SPEC = /table-screen\.spec\.ts$/;

export type Lane = 'all' | 'main' | 'table';

/** Couloir demandé (`TS_E2E_LANE`, posé par scripts/run-e2e.ts) — « all » par défaut. */
export function laneOf(): Lane {
  const lane = process.env.TS_E2E_LANE ?? 'all';
  if (lane === 'all' || lane === 'main' || lane === 'table') return lane;
  throw new Error(`E2E : TS_E2E_LANE inconnu (« ${lane} ») — attendu : all, main ou table.`);
}

// Base de données neuve par lancement (contrat du globalSetup, qui suppose un
// état vierge) — data/db/ est gitignoré.
const repoRoot = process.cwd();
const dbPath = path.resolve(repoRoot, 'data', 'db', 'e2e.sqlite');
// Illustrations d'objets : même contrat, dir jetable sous data/db/ (gitignoré).
const imagesPath = path.resolve(repoRoot, 'data', 'db', 'e2e-images');

/**
 * ⚠ Nettoyage garde-fou, à lancer UNE fois, dans le SEUL process qui démarre la
 * stack : le principal de Playwright (la config ré-importée par chaque worker
 * ne doit pas l'exécuter) ou le lanceur à deux couloirs. Un worker qui
 * l'exécutait effaçait la base (et les illustrations seedées par globalSetup)
 * sous les pieds du serveur (leçon e2e 2026-08-23 : GET /image → 404).
 */
export function resetStackFiles(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    rmSync(`${dbPath}${suffix}`, { force: true });
  }
  rmSync(imagesPath, { recursive: true, force: true });
}

/** Un serveur de la stack, tel que `webServer` de Playwright le décrit. */
export interface StackServer {
  /** Lancement, en shell, depuis `cwd`. */
  command: string;
  /** Prêt quand cette URL répond. */
  url: string;
  timeoutMs: number;
  cwd: string;
  env: Record<string, string>;
}

export const E2E_SERVERS: readonly StackServer[] = [
  {
    // L'API (migrations + seed du catalogue) avant listen — santé = prête.
    command: 'npx tsx apps/api/src/server.ts',
    url: `${API_BASE}/api/health`,
    timeoutMs: 90_000,
    cwd: '.',
    env: {
      PORT: String(E2E_API_PORT),
      DATABASE_PATH: dbPath,
      ITEM_IMAGES_PATH: imagesPath,
      JWT_SECRET: 'e2e-test-secret',
      // Tout le trafic vient de 127.0.0.1 : assouplir les seaux d'erreurs du
      // rate limiter pour éviter les flakes sur les asserts 4xx.
      RATE_LIMIT_ERROR_MAX: '500',
      RATE_LIMIT_AUTH_FAIL_MAX: '100',
      // Webhooks de table : la SEULE destination autorisée est le récepteur
      // que e2e/webhooks.spec.ts démarre elle-même (port fixe, voir env.ts) ;
      // délai court — un « Tester » qui échoue ne retient pas la spec.
      WEBHOOK_ALLOWED_ORIGINS: WEBHOOK_ORIGIN,
      WEBHOOK_TIMEOUT_MS: '2000',
    },
  },
  {
    // Web — vite dev, proxy /api + /ws vers l'API ci-dessus.
    command: `npx vite --port ${E2E_WEB_PORT} --strictPort --host 127.0.0.1`,
    url: WEB_BASE,
    timeoutMs: 90_000,
    cwd: 'apps/web',
    env: {
      DND_API_TARGET: API_BASE,
    },
  },
];
