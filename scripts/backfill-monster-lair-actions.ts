/**
 * Amendement ponctuel du seed bestiaire : les ACTIONS D'ANTRE des 26 monstres
 * du MM 2014 qui en portent (10 couleurs de dragon × adulte/vénérable, aboleth,
 * kraken, liche, seigneur momie, androsphinx, gynosphinx).
 *
 * AUCUNE source FR ne les transcrit (le repo 5e-drs ni les pages AideDD) et
 * open5e ne les porte pas : la source est `legendarygroups.json` de 5e.tools
 * (miroir GitHub 5etools-mirror-3), contenu MM 2014 traduit en FR (vocabulaire
 * 5e-drs : mètres, DD, conditions FR) dans `data/monsters-lair-actions.json`
 * — chaque slug porte {fr, en}, l'EN alimentant l'overlay anglais.
 *
 * Le premier entry de chaque liste est la consigne de timing (« Initiative
 * 20 »), puis les options nommées — le modèle {name, desc} n'a pas d'intro.
 *
 * Idempotent. Lancer : npx tsx scripts/backfill-monster-lair-actions.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = resolve(ROOT, 'data', 'monsters-seed.json');
const OVERLAY = resolve(ROOT, 'data', 'monsters-en.json');
const DATASET = resolve(ROOT, 'data', 'monsters-lair-actions.json');

interface LairEntry {
  name: string;
  desc: string;
}
interface DatasetRow {
  fr: LairEntry[];
  en: LairEntry[];
}
interface SeedRow {
  slug: string;
  lairActions?: LairEntry[] | null;
}
type OverlayRow = Record<string, Record<string, unknown>>;

const dataset = JSON.parse(readFileSync(DATASET, 'utf8')) as Record<string, DatasetRow>;
const seeds = JSON.parse(readFileSync(SEED, 'utf8')) as SeedRow[];
const overlays = JSON.parse(readFileSync(OVERLAY, 'utf8')) as OverlayRow;

const same = (a: LairEntry[] | null | undefined, b: LairEntry[]) =>
  JSON.stringify(a ?? null) === JSON.stringify(b);

let seedPatched = 0;
let overlayPatched = 0;
const bySlug = new Map(seeds.map((m) => [m.slug, m]));

for (const [slug, row] of Object.entries(dataset)) {
  const monster = bySlug.get(slug);
  if (!monster) {
    console.error(`Slug absent du seed : ${slug}`);
    process.exit(1);
  }
  if (!same(monster.lairActions, row.fr)) {
    monster.lairActions = row.fr;
    seedPatched++;
  }
  // Overlay EN : la clé lairActions fusionne par-dessus le FR en mode anglais.
  const overlay = overlays[slug];
  if (!overlay) {
    console.error(`Slug absent de l'overlay EN : ${slug}`);
    process.exit(1);
  }
  if (!same(overlay.lairActions as LairEntry[] | null, row.en)) {
    overlay.lairActions = row.en;
    overlayPatched++;
  }
}

writeFileSync(SEED, JSON.stringify(seeds, null, 2), 'utf8');
writeFileSync(OVERLAY, JSON.stringify(overlays, null, 2), 'utf8');
console.log(
  `✓ Actions d'antre posées : ${seedPatched} ligne(s) de seed, ${overlayPatched} overlay(s) EN ` +
    `(${Object.keys(dataset).length} slugs couverts).`,
);
