/**
 * Fichiers de locale (fr.json, en.json) → les fichiers web qui DISENT les
 * clés changées.
 *
 * Un fichier de locale est importé par i18n/index.ts, donc par toute page :
 * lu comme un fichier ordinaire, il viderait le périmètre à chaque retouche
 * de libellé — dans une application 100 % française, c'est une PR sur dix.
 * Ici, la clé est l'unité : une clé dont la valeur change (ajout, retrait,
 * retouche) désigne les fichiers qui la citent entre guillemets —
 * `t('survie.ressources.race')` comme le préfixe d'une clé dynamique
 * (t(`survie.etats.fatigue.${level}`) cite « `survie.etats.fatigue. »).
 * Ces fichiers-là deviennent les fichiers changés, et passent les règles
 * ordinaires (chrome → suite entière, périmètre d'une spec, hors périmètre →
 * suite entière).
 *
 * Le défaut reste la suite entière : pas de base de comparaison (liste
 * manuelle), JSON illisible, ou une clé qu'AUCUN fichier ne cite (clé
 * entièrement dynamique, ou servo uniquement par `t(variable)` d'ailleurs) —
 * on ne parie jamais qu'un libellé n'est affiché nulle part.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const LOCALE_FILES = [
  'apps/web/src/i18n/locales/fr.json',
  'apps/web/src/i18n/locales/en.json',
];

const WEB_SRC = 'apps/web/src';
const QUOTES = ["'", '"', '`'];

/** clé feuille (« a.b.c ») → valeur sérialisée. */
type Flat = Map<string, string>;

function flatten(value: unknown, prefix: string, out: Flat): void {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out.set(prefix, JSON.stringify(value) ?? 'undefined');
  }
}

/**
 * Clés dont la valeur diffère entre deux contenus d'un même fichier de locale
 * (null : l'un des deux n'est pas du JSON — tableaux et feuilles comparés
 * tels quels : une liste i18next est une valeur).
 */
export function changedLocaleKeys(oldText: string, newText: string): string[] | null {
  let before: Flat;
  let after: Flat;
  try {
    before = new Map<string, string>();
    after = new Map<string, string>();
    flatten(JSON.parse(oldText) as unknown, '', before);
    flatten(JSON.parse(newText) as unknown, '', after);
  } catch {
    return null;
  }
  const keys = new Set<string>();
  for (const [key, value] of after) {
    if (before.get(key) !== value) keys.add(key);
  }
  for (const key of before.keys()) {
    if (!after.has(key)) keys.add(key);
  }
  return [...keys].sort();
}

// Suffixe de pluriel i18next (`cle_one` / `cle_other`) : le code cite la TIGE
// — t('cle', { count }) — et i18next choisit la forme d'après le nombre.
const PLURAL_SUFFIX = /_(?:zero|one|two|few|many|other)$/;

/**
 * Fichiers qui citent la clé entre guillemets — ou, à défaut, son plus long
 * préfixe cité suivi d'un point (clé dynamique) ; [] si rien ne la cite.
 */
export function consumersOf(key: string, sources: ReadonlyMap<string, string>): string[] {
  const segments = key.split('.');
  for (let depth = segments.length; depth >= 1; depth--) {
    const head = segments.slice(0, depth).join('.');
    // Clé entière : citée telle quelle (la tige d'un pluriel aussi) ; préfixe :
    // suivi d'un point dans la même chaîne (`'survie.etats.` pour
    // t(`survie.etats.fatigue.${n}`)).
    const needles =
      depth === segments.length
        ? QUOTES.flatMap((quote) => [
            `${quote}${head}${quote}`,
            `${quote}${head.replace(PLURAL_SUFFIX, '')}${quote}`,
          ])
        : QUOTES.map((quote) => `${quote}${head}.`);
    const found: string[] = [];
    for (const [file, text] of sources) {
      if (needles.some((needle) => text.includes(needle))) found.push(file);
    }
    if (found.length > 0) return found.sort();
  }
  return [];
}

export interface LocaleExpansion {
  /** Fichiers à classer (les locales remplacées par leurs consommateurs). */
  files: string[];
  /** Suite entière imposée, et pourquoi (null : périmètre évaluable). */
  full: string | null;
  /** Une ligne lisible par locale développée (résumé de tête de tir). */
  notes: string[];
}

function gitShow(root: string, revision: string, file: string): string | null {
  try {
    return execFileSync('git', ['show', `${revision}:${file}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

/**
 * Remplace chaque locale changée par les fichiers qui citent ses clés
 * changées. `base` : révision qui porte l'ANCIEN contenu (ancêtre commun,
 * « before » d'une poussée) ; `sources` : texte des fichiers web candidats.
 */
export function expandLocaleChanges(
  root: string,
  files: readonly string[],
  base: string | null,
  sources: ReadonlyMap<string, string>,
): LocaleExpansion {
  const out: string[] = [];
  const notes: string[] = [];
  let full: string | null = null;

  for (const file of files) {
    if (!LOCALE_FILES.includes(file)) {
      out.push(file);
      continue;
    }
    if (base === null) {
      if (full === null) full = `${file} — locale changée sans base de comparaison`;
      continue;
    }
    const oldText = gitShow(root, base, file);
    let newText: string | null;
    try {
      newText = readFileSync(path.join(root, file), 'utf8');
    } catch {
      newText = null; // Locale supprimée : plus rien à comparer.
    }
    const keys = oldText === null || newText === null ? null : changedLocaleKeys(oldText, newText);
    if (keys === null) {
      if (full === null) full = `${file} — ancien ou nouveau contenu illisible`;
      continue;
    }
    const short = file.replace(`${WEB_SRC}/`, '');
    if (keys.length === 0) {
      // Mise en forme seule : aucun affichage ne bouge.
      notes.push(`${short} : aucune clé changée`);
      continue;
    }
    const consumers = new Set<string>();
    for (const key of keys) {
      const found = consumersOf(key, sources);
      if (found.length === 0) {
        if (full === null) full = `${file} — clé « ${key} » citée par aucun fichier connu`;
        continue;
      }
      for (const consumer of found) consumers.add(consumer);
    }
    if (full !== null) continue;
    notes.push(`${short} : ${keys.length} clé(s) → ${consumers.size} fichier(s)`);
    for (const consumer of consumers) out.push(consumer);
  }

  return { files: [...new Set(out)], full, notes };
}
