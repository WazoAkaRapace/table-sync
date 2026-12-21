/**
 * Amendement ponctuel du seed bestiaire : les VULNÉRABILITÉS aux dégâts.
 *
 * `import-monsters.ts` (5e-drs) ne les lit pas — `data/monsters-seed.json` n'en
 * portait aucune, alors que les sources 5e.tools (data/mm-bestiary-en.json,
 * champ `vulnerable`) en listent 21. Ce script pose `damageVulnerabilities` sur
 * les lignes concernées, par slug (les sources ne partagent aucune clef avec le
 * seed FR : la table ci-dessous est vérifiée à la main, un duplicata de source
 * — AideDD ET Créatures & Oppositions — reçoit la même liste).
 *
 * Idempotent. Lancer : npx tsx scripts/backfill-monster-vulnerabilities.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = resolve(ROOT, 'data', 'monsters-seed.json');

/** Slug du seed → vulnérabilités (vocabulaire singulier du seed : « feu », « froid »…). */
const VULNERABILITIES: Record<string, string[]> = {
  // Feu — MM p. 32 (Twig blight absent du catalogue), 124, 214, 216, 289 (Treant absent)
  'arbuste-eveille': ['feu'],
  'arbre-eveille': ['feu'],
  'mephite-de-poussiere': ['feu'],
  'mephite-poussiereux': ['feu'],
  epouvantail: ['feu'],
  momie: ['feu'],
  'momie-auguste': ['feu'],
  'seigneur-momie': ['feu'],
  // Froid — MM p. 124, 214, 215, 266
  'serpent-de-feu': ['froid'],
  'mephite-de-magma': ['froid'],
  'mephite-magmatique': ['froid'],
  salamandre: ['froid'],
  // Contondant — MM p. 223, 272-273 ; le méphite de glace cumule (MM p. 215)
  squelette: ['contondant'],
  'squelette-cheval-de-guerre': ['contondant'],
  'squelette-de-cheval-de-guerre': ['contondant'],
  'squelette-de-minotaure': ['contondant'],
  'squelette-minotaure': ['contondant'],
  'mephite-de-glace': ['contondant', 'feu'],
  'mephite-gele': ['contondant', 'feu'],
  // Radiant — MM p. 64, 261
  ombre: ['radiant'],
  'demon-des-ombres': ['radiant'],
  // Divers — MM p. 30 (Bodytaker Plant, VRGR, absent du catalogue), 124, 135, 257
  flumph: ['psychique'],
  'elementaire-de-la-terre': ['tonnerre'],
  rakshasa: ['perforant par les armes magiques brandies par des créatures bonnes'],
};

const seeds = JSON.parse(readFileSync(SEED, 'utf8')) as {
  slug: string;
  damageVulnerabilities?: string[] | null;
}[];

let patched = 0;
const missing = Object.keys(VULNERABILITIES).filter((slug) => !seeds.some((m) => m.slug === slug));
if (missing.length) {
  console.error(`Slugs inconnus dans le seed : ${missing.join(', ')}`);
  process.exit(1);
}
for (const m of seeds) {
  if (!(m.slug in VULNERABILITIES)) continue;
  const next = VULNERABILITIES[m.slug];
  if (JSON.stringify(m.damageVulnerabilities) === JSON.stringify(next)) continue;
  patched++;
  m.damageVulnerabilities = next;
}
writeFileSync(SEED, JSON.stringify(seeds, null, 2), 'utf8');
console.log(
  `Vulnérabilités posées sur ${patched} monstre(s) (${Object.keys(VULNERABILITIES).length} slugs couverts).`,
);
