#!/usr/bin/env tsx
/**
 * Garde i18n des pluriels : en français, la forme SINGULIÈRE sert aussi pour
 * zéro (« 0 combat », « 1 combat » — CLDR range 0 dans la catégorie `one`,
 * contrairement à l'anglais). Une clé `…_one` qui écrit son nombre en dur
 * (« 1 combat en cours ») affiche donc « 1 » quand il n'y en a AUCUN. Toute
 * clé `_one` du catalogue FR qui énonce un nombre le lit dans `{{count}}`.
 *
 * L'anglais n'est pas concerné (zéro va au pluriel) : la règle ne porte que
 * sur fr.json. Lancé par `npm run i18n:ratchet` (gate CI), après le ratchet
 * des littéraux.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const fr: Record<string, unknown> = JSON.parse(
  readFileSync(resolve(HERE, '../../apps/web/src/i18n/locales/fr.json'), 'utf8'),
);

const singular = Object.entries(fr).filter(([key]) => key.endsWith('_one'));
const offenders = singular
  .filter(
    ([, value]) => typeof value === 'string' && /\d/.test(value) && !value.includes('{{count}}'),
  )
  .map(([key, value]) => `${key} : ${JSON.stringify(value)}`);

if (offenders.length > 0) {
  console.error(
    `❌ pluriels : ${offenders.length} clé(s) singulière(s) écrivent un nombre en dur — en français elles servent aussi pour zéro, le nombre vient de {{count}} :\n` +
      offenders.map((o) => `  - ${o}`).join('\n'),
  );
  process.exit(1);
}
console.log(
  `✓ pluriels : aucune clé _one du catalogue FR n'écrit son nombre en dur (${singular.length} clés vérifiées)`,
);
