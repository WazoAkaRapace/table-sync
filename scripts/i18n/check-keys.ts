#!/usr/bin/env tsx
/**
 * Garde i18n des clés : toute clé LITTÉRALE demandée par l'interface —
 * `t('cle.en.slug')` dans apps/web/src, hors i18n/ — existe dans fr.json ET
 * en.json, seule ou sous ses formes plurielles (`_one` / `_other`).
 *
 * i18next rend la clé brute quand elle manque : « common.save » sur un
 * bouton, « app.sync.disconnected » dans la bannière — et rien ne le signale
 * tant qu'un joueur ne s'en plaint pas. Onze clés sont ainsi restées nues
 * d'août à décembre 2026, chacune née d'un chantier qui présumait la clé
 * déjà écrite par un autre.
 *
 * Les clés composées au runtime (`t(\`…${x}\`)`) échappent au balayage :
 * garde plancher, pas preuve.
 *
 * Lancé par `npm run i18n:ratchet` (gate CI), après les pluriels.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_SRC = resolve(HERE, '../../apps/web/src');
const load = (code: string): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(WEB_SRC, `i18n/locales/${code}.json`), 'utf8'));
const fr = load('fr');
const en = load('en');

/** Clé seule, ou l'une de ses formes plurielles i18next. */
const exists = (dict: Record<string, unknown>, key: string): boolean =>
  key in dict || `${key}_one` in dict || `${key}_other` in dict;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      // Le moteur i18n compose ses clés au runtime : hors balayage.
      return path === resolve(WEB_SRC, 'i18n') ? [] : walk(path);
    }
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

// Clé demandée en littéral par un `t('…')` (aussi `i18next.t('…')`), hors
// commentaires — un exemple en commentaire n'est pas une clé demandée.
const LITERAL_KEY = /\bt\(\s*'([A-Za-z0-9_.-]+)'/g;
const missing = new Map<string, Set<string>>();
for (const file of walk(WEB_SRC)) {
  const source = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const match of source.matchAll(LITERAL_KEY)) {
    const key = match[1];
    if (exists(fr, key) && exists(en, key)) continue;
    const where = [...(exists(fr, key) ? [] : ['fr']), ...(exists(en, key) ? [] : ['en'])].join(
      ' et ',
    );
    if (!missing.has(key)) missing.set(key, new Set());
    missing.get(key)!.add(`${relative(WEB_SRC, file)} (${where})`);
  }
}

if (missing.size > 0) {
  const lines = [...missing].map(([key, files]) => `- ${key} ← ${[...files].join(', ')}`);
  console.error(
    `❌ clés i18n : ${missing.size} clé(s) demandée(s) par l'interface manque(nt) dans un catalogue — i18next affiche la clé brute :\n` +
      lines.map((l) => `  ${l}`).join('\n'),
  );
  process.exit(1);
}
console.log(
  `✓ clés i18n : toute clé littérale t('…') d'apps/web/src existe dans fr.json et en.json (${walk(WEB_SRC).length} fichiers balayés)`,
);
