/**
 * Résolution du périmètre — l'unique entrée, partagée par playwright.config.ts
 * (testIgnore), scripts/run-e2e.ts (lanceur local + amorce CI) et le
 * selftest. Enchaîne : forçage éventuel → fichiers changés (changed.ts) →
 * locales développées en fichiers consommateurs (locale.ts) → sélection
 * (select.ts) sur le graphe d'imports (graph.ts) et le manifeste.
 *
 * Le résultat est sérialisé dans `TS_E2E_SCOPE` : Playwright ré-importe la
 * config dans CHAQUE worker — le process principal calcule UNE fois, les
 * workers (et le reporter de fin de tir) ne font que relire.
 */
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { changedFiles, type ChangeSet, repoRoot } from './changed';
import { ImportGraph } from './graph';
import { MANIFEST, type Manifest } from './manifest';
import { expandLocaleChanges, LOCALE_FILES } from './locale';
import { buildScopeContext, ignoreRegex, select, type Selection } from './select';

export const SCOPE_ENV = 'TS_E2E_SCOPE';

export interface ScopeResolution {
  selection: Selection;
  /** Comment la liste des fichiers changés a été obtenue (null : périmètre forcé). */
  changes: ChangeSet | null;
  /** Suite entière imposée : pourquoi le périmètre n'a pas été évalué. */
  forced: string | null;
  /** Nombre de specs de la suite. */
  total: number;
  /** Développements opérés sur la liste (locales → fichiers qui citent les clés). */
  notes: string[];
}

export const isMainProcess = !process.env.TEST_WORKER_INDEX;

/** Toutes les specs de la suite (noms de fichiers, l'ordre de la suite). */
export function listSpecs(root: string): string[] {
  return readdirSync(path.join(root, 'e2e'))
    .filter((file) => file.endsWith('.spec.ts'))
    .sort();
}

// ---------------------------------------------------------------------------
// Cible explicite sur la ligne de commande = le périmètre ne s'en mêle pas
// ---------------------------------------------------------------------------

// Options de `playwright test` qui PRENNENT une valeur : le token qui les suit
// n'est pas un filtre de fichier. Une option valeur inconnue d'ici se lit
// comme une cible → suite entière : l'erreur ne peut être que du trop-plein.
const VALUE_OPTIONS = new Set([
  '-b',
  '--browser',
  '-c',
  '--config',
  '-g',
  '--grep',
  '--grep-invert',
  '-j',
  '--workers',
  '-o',
  '--output',
  '-p',
  '--project',
  '--only-changed',
  '--repeat-each',
  '--repeats',
  '--reporter',
  '--shard',
  '--timeout',
  '--trace',
  '--ui-host',
  '--ui-port',
]);

// Modes interactifs et rejeux ciblés : on nomme ce qu'on veut voir.
const BYPASS_FLAGS = new Set([
  '--debug',
  '-d',
  '--grep',
  '-g',
  '--grep-invert',
  '--last-failed',
  '--only-changed',
  '--ui',
]);

/**
 * Nomme la cible explicite portée par la ligne de commande de `playwright test`
 * (fichier(s), --grep, --ui, --debug, --last-failed…) ou null. Tout ce qui
 * arrive après `--` est pour les tests, pas pour le périmètre.
 */
export function explicitTarget(argv: readonly string[]): string | null {
  const args = [...argv];
  const dashDash = args.indexOf('--');
  if (dashDash >= 0) args.length = dashDash;
  if (args[0] === 'test') args.shift();

  const filters: string[] = [];
  const flags: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (VALUE_OPTIONS.has(token)) {
      i += 1; // saute la valeur
      if (BYPASS_FLAGS.has(token)) flags.push(token);
    } else if (token.startsWith('-')) {
      const flag = token.split('=')[0];
      if (BYPASS_FLAGS.has(flag)) flags.push(flag);
    } else {
      filters.push(token);
    }
  }
  if (filters.length > 0) return `fichier(s) : ${filters.join(' ')}`;
  return flags.length > 0 ? flags.join(' ') : null;
}

// ---------------------------------------------------------------------------
// La résolution
// ---------------------------------------------------------------------------

export interface ResolveInput {
  root: string;
  env: NodeJS.ProcessEnv;
  /** `process.argv.slice(2)` du process qui fait tourner Playwright. */
  argv: readonly string[];
  manifest?: Manifest;
}

export function resolveScope({
  root,
  env,
  argv,
  manifest = MANIFEST,
}: ResolveInput): ScopeResolution {
  const total = listSpecs(root).length;

  const forced = ((): string | null => {
    if (env.E2E_SCOPE === 'all') return 'E2E_SCOPE=all — suite entière demandée';
    const target = explicitTarget(argv);
    return target ? `cible explicite (${target})` : null;
  })();
  if (forced) {
    return {
      selection: {
        mode: 'full',
        selected: listSpecs(root),
        skipped: [],
        reason: forced,
        why: new Map(),
        ignored: [],
      },
      changes: null,
      forced,
      total,
      notes: [],
    };
  }

  const changes = changedFiles(root, env);
  const specs = listSpecs(root);
  if (changes.all) {
    return {
      selection: {
        mode: 'full',
        selected: specs,
        skipped: [],
        reason: changes.why,
        why: new Map(),
        ignored: [],
      },
      changes,
      forced: null,
      total,
      notes: [],
    };
  }

  const graph = ImportGraph.load(root);
  const ctx = buildScopeContext(graph, manifest, specs);
  const expanded = expandLocales(root, graph, changes);
  if (expanded.full !== null) {
    return {
      selection: {
        mode: 'full',
        selected: specs,
        skipped: [],
        reason: expanded.full,
        why: new Map(),
        ignored: [],
      },
      changes,
      forced: null,
      total,
      notes: expanded.notes,
    };
  }
  const selection = select(ctx, manifest, expanded.files);
  return { selection, changes, forced: null, total, notes: expanded.notes };
}

/**
 * Une locale changée ne vaut pas par elle-même (importée par i18n/index.ts,
 * donc par toute page) : elle désigne les fichiers web qui citent ses clés
 * changées (locale.ts). Les textes ne sont lus que s'il y a une locale à
 * développer.
 */
function expandLocales(
  root: string,
  graph: ImportGraph,
  changes: Extract<ChangeSet, { all: false }>,
): { files: string[]; full: string | null; notes: string[] } {
  if (!changes.files.some((file) => LOCALE_FILES.includes(file))) {
    return { files: changes.files, full: null, notes: [] };
  }
  const sources = new Map<string, string>();
  for (const file of graph.filesUnder('apps/web/src/', /\.tsx?$/)) {
    sources.set(file, graph.read(file));
  }
  return expandLocaleChanges(root, changes.files, changes.base, sources);
}

/** Écarte les specs non sélectionnées (undefined : rien à écarter). */
export function testIgnoreOf(selection: Selection): RegExp | undefined {
  return selection.mode === 'scoped' ? ignoreRegex(selection.skipped) : undefined;
}

// ---------------------------------------------------------------------------
// Mémo inter-process (config ré-importée par chaque worker)
// ---------------------------------------------------------------------------

let cached: ScopeResolution | null = null;

// JSON ne sait pas sérialiser une Map (il en ferait un objet vide) : les
// raisons passent en entrées, et la Map se reconstruit à la relecture.
type StoredResolution = Omit<ScopeResolution, 'selection'> & {
  selection: Omit<Selection, 'why'> & { why: [string, string[]][] };
};

/** Résout UNE fois par arbre de process : le principal calcule, les workers relisent. */
export function resolveScopeOnce(): ScopeResolution {
  if (cached) return cached;
  const stored = process.env[SCOPE_ENV];
  if (!isMainProcess && stored) {
    const read = JSON.parse(stored) as StoredResolution;
    cached = { ...read, selection: { ...read.selection, why: new Map(read.selection.why) } };
    return cached;
  }
  const root = repoRoot();
  if (root === null) {
    throw new Error('Périmètre E2E : racine du repo introuvable (git rev-parse --show-toplevel).');
  }
  cached = resolveScope({ root, env: process.env, argv: process.argv.slice(2) });
  const { why, ...selection } = cached.selection;
  const storedShape: StoredResolution = {
    ...cached,
    selection: { ...selection, why: [...why] },
  };
  process.env[SCOPE_ENV] = JSON.stringify(storedShape);
  return cached;
}

// ---------------------------------------------------------------------------
// Résumé lisible
// ---------------------------------------------------------------------------

const short = (spec: string): string => spec.replace(/\.spec\.ts$/, '');

/** Le bloc affiché en tête de tir (et par `npm run test:e2e -- --scope`). */
export function describeScope(scope: ScopeResolution): string {
  const { selection } = scope;
  const head =
    selection.mode === 'full' ? 'Périmètre E2E — suite ENTIÈRE' : 'Périmètre E2E — tir périmétré';
  const lines = [head];
  if (selection.mode === 'full') {
    lines.push(`  raison : ${selection.reason ?? '?'}`);
    if (scope.changes && !scope.changes.all) {
      lines.push(`  fichiers changés : ${scope.changes.source}`);
    }
    lines.push(...scope.notes.map((note) => `  ${note}`));
    return lines.join('\n');
  }
  if (scope.changes && !scope.changes.all) lines.push(`  changé depuis : ${scope.changes.source}`);
  lines.push(...scope.notes.map((note) => `  ${note}`));
  if (selection.selected.length === 0) {
    lines.push("  aucune spec à jouer : rien n'a changé dans un périmètre connu.");
    return lines.join('\n');
  }
  lines.push(
    `  ${selection.selected.length}/${scope.total} specs jouées, ${selection.skipped.length} écartées`,
  );
  for (const spec of selection.selected) {
    const reasons = selection.why.get(spec) ?? [];
    lines.push(
      `    + ${short(spec)} — ${reasons.slice(0, 3).join(', ')}${reasons.length > 3 ? ', …' : ''}`,
    );
  }
  lines.push(`  écartées : ${selection.skipped.map(short).join(', ')}`);
  return lines.join('\n');
}

/** Rappel de FIN de tir : un tir périmétré vert n'est pas la suite entière. */
export function scopeReminder(scope: ScopeResolution): string | null {
  if (scope.selection.mode !== 'scoped' || scope.selection.skipped.length === 0) return null;
  const n = scope.selection.skipped.length;
  return (
    `Périmètre E2E — ${n} spec${n > 1 ? 's' : ''} non jouée${n > 1 ? 's' : ''} ` +
    `(rien n'a changé dans leur périmètre). Suite entière : npm run test:e2e:all`
  );
}
