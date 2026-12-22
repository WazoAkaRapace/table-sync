/**
 * Amendement ponctuel du seed bestiaire : le NOMBRE d'actions légendaires
 * par tour (« 3 actions légendaires » de l'intro du bloc SRD).
 *
 * `import-monsters.ts` (5e-drs) et `import-aidedd-monsters.ts` (AideDD) n'en
 * portaient pas — ils ne gardaient que les ENTRÉES de la section, pas son
 * intro. Les deux parseurs portent désormais le champ (re-import complet =
 * seed complet) ; ce script rattrape le seed EXISTANT sans re-importer :
 *
 * 1. clone local em-squared/5e-drs (gabarit import-monsters.ts) — chaque
 *    slug seedé présent dans le bestiaire source repasse `parseBody` ;
 * 2. les monstres du supplément AideDD restants : fetch de LA page concernée
 *    (les slugs seedés sont les slugs AideDD) et `parseMonsterPage`.
 *
 * Idempotent. Lancer : npx tsx scripts/backfill-monster-legendary-counts.ts
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRepoClone, parseBody } from './import-monsters.ts';
import { AIDEDD_MONSTER, fetchText, parseMonsterPage } from './import-aidedd-monsters.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = resolve(ROOT, 'data', 'monsters-seed.json');

interface SeedRow {
  slug: string;
  legendaryActions?: { name: string; desc: string }[];
  legendaryActionsPerTurn?: number | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const seeds = JSON.parse(readFileSync(SEED, 'utf8')) as SeedRow[];
  const targets = seeds.filter((m) => (m.legendaryActions?.length ?? 0) > 0);
  console.log(`Monstres seedés avec actions légendaires : ${targets.length}`);

  // ---- 1. Source 5e-drs (clone local, slug = nom du répertoire) ----
  const repoDir = await ensureRepoClone();
  const bestiaireDir = resolve(repoDir, 'docs', 'bestiaire');
  const sourceDirs = new Set(readdirSync(bestiaireDir));

  let fromDrs = 0;
  const pending: SeedRow[] = [];
  for (const m of targets) {
    // Idempotent : un compte déjà posé (re-run) n'est ni recalculé ni re-fetché.
    if (m.legendaryActionsPerTurn !== null && m.legendaryActionsPerTurn !== undefined) continue;
    const mdPath = resolve(bestiaireDir, m.slug, 'README.md');
    if (!sourceDirs.has(m.slug) || !existsSync(mdPath)) {
      pending.push(m);
      continue;
    }
    const count = parseBody(readFileSync(mdPath, 'utf8')).legendaryActionsPerTurn;
    if (count === null) {
      pending.push(m);
      continue;
    }
    m.legendaryActionsPerTurn = count;
    fromDrs++;
  }
  console.log(`5e-drs : ${fromDrs} compte(s) posé(s)`);

  // ---- 2. Supplément AideDD (fetch des pages restantes) ----
  let fromAideDD = 0;
  const stillMissing: string[] = [];
  for (const [i, m] of pending.entries()) {
    if (i > 0) await sleep(120); // même throttle que l'import AideDD
    let html: string;
    try {
      html = await fetchText(AIDEDD_MONSTER(m.slug));
    } catch (err) {
      console.warn(`  ✗ ${m.slug} — fetch: ${(err as Error).message}`);
      stillMissing.push(m.slug);
      continue;
    }
    const parsed = parseMonsterPage(m.slug, html);
    const count = parsed.ok ? (parsed.monster?.legendaryActionsPerTurn ?? null) : null;
    if (count === null) {
      stillMissing.push(m.slug);
      continue;
    }
    m.legendaryActionsPerTurn = count;
    fromAideDD++;
  }
  console.log(`AideDD : ${fromAideDD} compte(s) posé(s)`);

  // ---- Contrôle : distribution des comptes (les dragons classiques = 3) ----
  const distribution = new Map<number, number>();
  for (const m of targets) {
    const n = m.legendaryActionsPerTurn;
    if (n !== null && n !== undefined) distribution.set(n, (distribution.get(n) ?? 0) + 1);
  }
  console.log(
    `Distribution : ${[...distribution.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([n, c]) => `${n}/tour → ${c}`)
      .join(', ')}`,
  );

  const patched = targets.filter(
    (m) => m.legendaryActionsPerTurn !== null && m.legendaryActionsPerTurn !== undefined,
  );
  writeFileSync(SEED, JSON.stringify(seeds, null, 2), 'utf8');
  console.log(
    `✓ ${patched.length}/${targets.length} monstres portent leur compte par tour` +
      (stillMissing.length
        ? ` — restés null : ${stillMissing.join(', ')}`
        : ' (couverture complète)'),
  );
}

main().catch((err) => {
  console.error('✗ Backfill failed:', err);
  process.exit(1);
});
