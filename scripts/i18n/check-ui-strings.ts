#!/usr/bin/env tsx
/**
 * Ratchet i18n : compte les caractères accentués FR restants dans apps/web/src
 * (hors commentaires, hors i18n/) et échoue si ça REMONTE au-dessus de la
 * baseline. Chaque lot de traduction doit faire descendre la baseline —
 * recalcul avec --update. Voir docs/i18n-app-translation-plan.md § 4.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../apps/web/src');
const BASELINE = resolve(HERE, 'ui-strings-baseline.json');

const ACC = /[àâçéèêëîïôùûüœÀÂÇÉÈÊËÎÏÔÙÛÜŒ]/g;
// FR non accentué — mots SÛRS (aucune collision EN/Tailwind)
const FR_UI =
  /\b(fermer|ajouter|annuler|enregistrer|supprimer|modifier|rechercher|créer|retirer|nouvelle?|aucun|aucune|rencontres?|monstres?|joueurs?|combattants?|maîtrises?|compétences?|sous-classe|personnages?|groupes?|sauvegarde|épuisement|encombrement|encombré|portage|utilisations?|inspiration|concentration|initiative|dégâts|quantité|poids|niveaux|disposition|invitations?|langues?|armures?)\b/gi;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'i18n' || name.startsWith('.')) continue;
    const p = resolve(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(tsx|ts)$/.test(name)) out.push(p);
  }
  return out;
}

const perFile: Record<string, number> = {};
for (const file of walk(ROOT)) {
  let src = readFileSync(file, 'utf8');
  src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  // Liste blanche : littéraux FR qui sont des CLÉS de logique/données (noms de
  // classe comparés, conditions stockées, listes SRD) — pas de l'affichage.
  src = src
    .replace(/(?:===|!==|==|\.includes\(|\.indexOf\(|\.filter\()[^\n]*/g, (l) =>
      l.replace(/'[^']*'/g, "''"),
    )
    .replace(/case '[^']*':/g, "case '':")
    // Clés i18n en slug pointé ('traits.ajouter') et préfixes dynamiques
    // (`pnj.disposition.${d}`) : le mot-liste FR ne doit pas sanctionner
    // le wiring t() — seules les chaînes d'affichage comptent.
    .replace(/'([a-z0-9]+(?:\.[a-z0-9-]+)+)'/g, "''")
    .replace(/`([a-z0-9]+(?:\.[a-z0-9-]+)+)\.\$\{/g, '`${')
    // Intérieurs d'interpolation ${…} : des identifiants, jamais du texte
    // affiché (le mot-listé vivrait dans la DÉFINITION de la variable,
    // comptée là-bas). Sans ça, le wiring t() serait sanctionné selon le nom
    // du membre interpolé.
    // Note de dépendances (ex-suppression Biome) : la chaîne de remplacement vise littéralement "${}"
    .replace(/\$\{[^}]*\}/g, '${}')
    // Accès au CHAMP combatant.initiative : une clé de donnée SRD/API (le
    // lecteur du rail et l'échelle du MD la lisent partout), pas du texte
    // affiché — le libellé UI « Initiative » nu, lui, continue de compter.
    // Même clé en POSITION de clé d'objet ou de membre de type
    // (`initiative: c.initiative`, `initiative: number | null`) : le modèle
    // de l'écran de table (pages/table/tableModel.ts) projette le champ sous
    // cette forme — identifiant de donnée, jamais du texte affiché.
    .replace(/\.initiative\b/g, '.')
    .replace(/\binitiative\s*:/g, ':')
    // Sorts personnalisés (PR3) : `concentration` est la CLÉ du contrat API
    // Spell (payload POST/PATCH, colonne spells, champ embarqué des listes) —
    // identifiant de donnée comme .initiative, et mot identique en anglais.
    // Les libellés UI passent par t('sortcustom.concentration').
    .replace(/\bconcentration\b/g, '')
    // Noms de glyphes SVG (Glyph.tsx) : `name="concentration"`, clé du
    // registre `concentration: (` et membre de l'union GlyphName — ce sont
    // des identifiants d'icône (comme .initiative ou id: de tuto), jamais
    // du texte affiché.
    .replace(/\bname="[a-z-]+"/g, 'name=""')
    // Données SRD FR du panneau monstre (MonsterFields.tsx) : valeurs par
    // défaut et listes de types comparées aux constantes shared
    // (MONSTER_TYPES_FR, types de dégâts) — des CLÉS de données, pas du
    // texte affiché (les libellés passent par t()).
    .replace(/'(Humanoïde|nécrotique)'/g, "''")
    .replace(/^\s*\| '[a-z-]+'(;)?\s*$/gm, "| '';")
    .replace(/'\{\{[^}]*\}\}'/g, "''")
    .replace(/^([ \t]+)[a-z][a-z-]*: \($/gm, '$1: (')
    // Visite guidée : les ids d'étapes ({ id: 'portage', … }) et les cibles
    // tuto('stats-portage') / data-tuto="stats-portage" sont des identifiants
    // de logique (docs/tutorial-script.md), jamais du texte affiché.
    .replace(/\bid: '[a-z0-9-]+'/g, "id: ''")
    .replace(/\btuto\('[a-z0-9-]+'\)/g, "tuto('')")
    .replace(/data-tuto="[^"]*"/g, 'data-tuto=""')
    // tuto="stats-portage" : prop JSX du composant Panel/StatTile (même rôle
    // que data-tuto — le composant la pose en attribut data-tuto).
    .replace(/\btuto="[^"]*"/g, 'tuto=""')
    .replace(/dataTuto="[^"]*"/g, 'dataTuto=""');
  const n = [...src.matchAll(ACC)].length + [...src.matchAll(FR_UI)].length;
  if (n > 0) perFile[file.replace(`${ROOT}/`, '')] = n;
}
const total = Object.values(perFile).reduce((a, b) => a + b, 0);

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify({ total, perFile }, null, 2)}\n`);
  console.log(`baseline mise à jour : ${total} caractères FR résiduels`);
  process.exit(0);
}

let baseline = { total: 0 };
try {
  baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
} catch {
  console.error('baseline absente — lance `npm -w @table-sync/web run i18n:ratchet -- --update`');
  process.exit(1);
}

console.log(`FR résiduel : ${total} (baseline ${baseline.total})`);
if (total > baseline.total) {
  console.error(
    '❌ régression : du français hors catalogue est réapparu — passe par t() ou abaisse la baseline en traduisant.',
  );
  process.exit(1);
}
if (total < baseline.total) {
  console.log(
    `✓ progrès : ${baseline.total - total} caractères traduits — mets à jour la baseline (--update) dans le même commit.`,
  );
}
