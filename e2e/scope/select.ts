/**
 * Sélection périmétrée de la suite E2E — cœur PUR (le graphe d'imports en
 * entrée, ni git ni process) : « pour ces fichiers changés, quelles specs
 * jouer ? »
 *
 * Le contrat, dans l'ordre (première règle qui s'applique) :
 *  1. `e2e/<nom>.spec.ts` changée → cette spec est jouée (et ses dépendantes).
 *  2. Chrome de l'APPLICATION (dérivé de main.tsx et App.tsx, routes qu'il
 *     appelle comprises) ou déclencheur GLOBAL (verrou, shared, données, socle
 *     API…) → la suite ENTIÈRE.
 *  3. Fichier SANS EFFET (docs, site, journal…) → ignoré.
 *  4. Fichier de code → les specs dont le périmètre le contient (fermeture
 *     d'imports de leurs racines) ; si AUCUNE ne le couvre → suite entière
 *     (un fichier hors périmètre ne doit jamais passer inaperçu).
 *  5. Tout le reste → suite entière.
 *
 * Le défaut est donc TOUJOURS la suite entière : spec absente du manifeste,
 * fichier inconnu, racine typo… La précision ne vient que de ce qui est
 * déclaré — scripts/test-e2e-scope.ts verrouille que le manifeste est sain
 * et que chaque fichier de code appartient à un périmètre.
 */
import { CODE_ROOTS, type ImportGraph } from './graph';
import type { Manifest, SpecScope } from './manifest';

// ---------------------------------------------------------------------------
// Globs (chemins relatifs à la racine du repo) — `**`, `*`, `?` suffisent
// ---------------------------------------------------------------------------

const globCache = new Map<string, RegExp>();

function globToRegExp(pattern: string): RegExp {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        source += '(?:[^/]+/)*'; // `**/` = zéro ou plusieurs segments
        i += 2;
      } else {
        source += '.*'; // `**` en fin = tout le reste
        i += 1;
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

// `apps/web/src` + `/**/*.tsx` matche `apps/web/src/a.tsx` ET `apps/web/src/a/b.tsx`.
// (Un glob « étoile étoile barre oblique » ne peut pas vivre dans un commentaire
// en bloc : il le referme.)
export function matchesGlob(file: string, pattern: string): boolean {
  let re = globCache.get(pattern);
  if (!re) {
    re = globToRegExp(pattern);
    globCache.set(pattern, re);
  }
  return re.test(file);
}

// ---------------------------------------------------------------------------
// Périmètres : racines déclarées → ensembles de fichiers
// ---------------------------------------------------------------------------

const WEB_SRC = 'apps/web/src';
const API_ROUTES = 'apps/api/src/routes';

export interface ScopeContext {
  /** Toutes les specs (noms de fichiers, ordre alphabétique — l'ordre de la suite). */
  specs: string[];
  /** spec → fichiers de son périmètre. */
  scopes: Map<string, Set<string>>;
  /** fichier → specs dont le périmètre le contient. */
  owners: Map<string, string[]>;
  /** spec → specs dont elle attend les effets de bord. */
  requires: Map<string, string[]>;
  /** Specs jouées quoi qu'il arrive : celles absentes du manifeste. */
  unlisted: string[];
  /** Chrome de l'application (chargé ou appelé sur toute page) : déclencheur global. */
  appChrome: Set<string>;
}

function rootsOf(scope: SpecScope): string[] {
  return [
    ...(scope.sheet ?? []).map((file) => `${WEB_SRC}/${file}`),
    ...(scope.gm ?? []).map((file) => `${WEB_SRC}/${file}`),
    ...(scope.web ?? []).map((file) => `${WEB_SRC}/${file}`),
    ...(scope.api ?? []).map((file) => `${API_ROUTES}/${file}`),
    ...(scope.files ?? []),
  ];
}

/**
 * Chrome d'un shell : ce que le shell EST (lui et ses imports STATIQUES, en
 * fermeture statique), pas ce qu'il SE CONTENTE de monter (`mounted` : les
 * onglets de la fiche et du pupitre, les widgets qu'App monte — arrêtés
 * nets, ils restent les racines de leurs propres specs ; les pages lazy
 * d'App ne sont déjà pas des imports statiques). Les imports dynamiques du
 * chrome ne sont PAS suivis : ce qu'il charge à la demande est une
 * fonctionnalité, à rattacher à une spec — le gate de couverture refuse
 * l'oubli.
 */
function chromeOf(graph: ImportGraph, shell: Manifest['shell']['app']): Set<string> {
  const mounted = new Set(shell.mounted.map((file) => `${WEB_SRC}/${file}`));
  return graph.closure(shell.entries, { dynamic: false, stop: mounted });
}

/**
 * Ce qu'un chrome APPELLE fait partie du chrome : les routes (et leurs
 * helpers, en fermeture) qu'un de ses fichiers web appelle en littéral
 * `/api/…` tournent sur toute page qui le porte. App.tsx, auth.tsx, api.ts
 * et le bandeau de concentration joignent /auth/me, /auth/token,
 * /characters/:id et /parties/:id/open à CHAQUE chargement — lus du seul
 * point de vue des racines d'une spec, ces routes n'étaient possédées que
 * par 23 à 43 specs sur 48.
 */
function withCalledRoutes(graph: ImportGraph, chrome: Set<string>): Set<string> {
  for (const file of graph.closure(graph.routesCalledBy(chrome))) chrome.add(file);
  return chrome;
}

export function buildScopeContext(
  graph: ImportGraph,
  manifest: Manifest,
  specs: string[],
): ScopeContext {
  const appChrome = withCalledRoutes(graph, chromeOf(graph, manifest.shell.app));
  const sheetChrome = withCalledRoutes(graph, chromeOf(graph, manifest.shell.sheet));
  const gmChrome = withCalledRoutes(graph, chromeOf(graph, manifest.shell.gm));
  // Une racine égale à l'entrée d'un shell dit « son chrome, pas ses onglets ».
  const shellEntries = new Set([...manifest.shell.sheet.entries, ...manifest.shell.gm.entries]);

  const scopes = new Map<string, Set<string>>();
  const requires = new Map<string, string[]>();
  const unlisted: string[] = [];

  const add = (spec: string, files: Set<string>): void => {
    let set = scopes.get(spec);
    if (!set) {
      set = new Set<string>();
      scopes.set(spec, set);
    }
    for (const file of files) set.add(file);
  };

  for (const spec of specs) {
    const scope = manifest.scopes[spec];
    if (!scope) {
      unlisted.push(spec);
      continue;
    }
    // Chrome de la fiche / du pupitre : la spec y ouvre au moins un onglet.
    if ((scope.sheet?.length ?? 0) > 0) add(spec, sheetChrome);
    if ((scope.gm?.length ?? 0) > 0) add(spec, gmChrome);
    const roots = rootsOf(scope).filter((root) => !shellEntries.has(root));
    if (roots.length > 0) {
      const files = graph.closure(roots);
      // Axe web → API : les routes qu'appellent ces fichiers (en littéral
      // `/api/…`) suivent la spec — et leurs helpers avec eux.
      const routes = graph.routesCalledBy(files);
      if (routes.length > 0) {
        for (const route of graph.closure(routes)) files.add(route);
      }
      add(spec, files);
    }
    if (scope.requires) requires.set(spec, scope.requires);
  }

  // Index inverse, dérivé une fois tous les périmètres posés (sans doublon).
  const owners = new Map<string, string[]>();
  for (const spec of specs) {
    for (const file of scopes.get(spec) ?? []) {
      const list = owners.get(file);
      if (list) list.push(spec);
      else owners.set(file, [spec]);
    }
  }

  return { specs, scopes, owners, requires, unlisted, appChrome };
}

// ---------------------------------------------------------------------------
// Classification d'un fichier changé
// ---------------------------------------------------------------------------

export type Verdict =
  | { kind: 'spec'; spec: string }
  | { kind: 'full'; why: string }
  | { kind: 'ignore' }
  | { kind: 'scope'; specs: string[] }
  | { kind: 'unmapped'; declared: boolean };

const SPEC_FILE = /^e2e\/([^/]+)\.spec\.ts$/;

export function isCodeFile(file: string): boolean {
  return CODE_ROOTS.some((dir) => file.startsWith(`${dir}/`));
}

export function classify(file: string, ctx: ScopeContext, manifest: Manifest): Verdict {
  const spec = SPEC_FILE.exec(file);
  if (spec) return { kind: 'spec', spec: `${spec[1]}.spec.ts` };

  if (ctx.appChrome.has(file)) {
    return { kind: 'full', why: 'chrome de l\u2019application (chargé ou appelé sur toute page)' };
  }
  for (const [pattern, why] of manifest.global) {
    if (matchesGlob(file, pattern)) return { kind: 'full', why };
  }
  if (manifest.ignorable.some((pattern) => matchesGlob(file, pattern))) {
    return { kind: 'ignore' };
  }
  const owners = ctx.owners.get(file);
  if (owners && owners.length > 0) {
    // Dans le périmètre de TOUTES les specs : la suite entière, dite comme telle.
    if (owners.length >= ctx.specs.length) {
      return { kind: 'full', why: 'partagé par toutes les specs' };
    }
    return { kind: 'scope', specs: owners };
  }
  if (isCodeFile(file)) {
    return { kind: 'unmapped', declared: manifest.knownUncovered.includes(file) };
  }
  return { kind: 'full', why: 'fichier inconnu du périmètre' };
}

// ---------------------------------------------------------------------------
// La sélection
// ---------------------------------------------------------------------------

export interface Selection {
  mode: 'full' | 'scoped';
  /** Specs à jouer (scopé : prérequis compris ; suite entière : toutes). */
  selected: string[];
  /** Specs écartées (toujours vide en suite entière). */
  skipped: string[];
  /** Suite entière : le déclencheur, lisible. */
  reason: string | null;
  /** spec → pourquoi elle est jouée (scopé). */
  why: Map<string, string[]>;
  /** Fichiers changés sans effet sur la suite. */
  ignored: string[];
}

export function select(ctx: ScopeContext, manifest: Manifest, changed: string[]): Selection {
  const why = new Map<string, string[]>();
  const ignored: string[] = [];
  let full: string | null = null;

  const take = (spec: string, reason: string): void => {
    const list = why.get(spec);
    if (list) list.push(reason);
    else why.set(spec, [reason]);
  };

  for (const file of changed) {
    const verdict = classify(file, ctx, manifest);
    if (verdict.kind === 'full') {
      if (full === null) full = `${file} — ${verdict.why}`;
    } else if (verdict.kind === 'unmapped') {
      const hint = verdict.declared
        ? 'sans périmètre E2E déclaré'
        : 'fichier de code hors périmètre connu — à rattacher dans e2e/scope/manifest.ts';
      if (full === null) full = `${file} — ${hint}`;
    } else if (verdict.kind === 'ignore') {
      ignored.push(file);
    } else if (verdict.kind === 'spec') {
      take(verdict.spec, 'spec modifiée');
    } else {
      for (const spec of verdict.specs) take(spec, file);
    }
  }

  if (full !== null) {
    return {
      mode: 'full',
      selected: ctx.specs,
      skipped: [],
      reason: full,
      why,
      ignored,
    };
  }

  // Rien n'a changé : aucune spec n'a de raison de jouer.
  if (changed.length === 0) {
    return { mode: 'scoped', selected: [], skipped: ctx.specs, reason: null, why, ignored };
  }

  // Toute spec absente du manifeste est jouée : le défaut n'est jamais un saut.
  for (const spec of ctx.unlisted) take(spec, 'hors manifeste — jouée par défaut');

  // Fermeture des prérequis (état partagé : une base, workers: 1).
  const queue = [...why.keys()];
  while (queue.length > 0) {
    const spec = queue.pop();
    const needs = spec === undefined ? undefined : ctx.requires.get(spec);
    if (!needs) continue;
    for (const need of needs) {
      if (why.has(need)) continue;
      take(need, `prérequis de ${spec}`);
      queue.push(need);
    }
  }

  return {
    mode: 'scoped',
    selected: ctx.specs.filter((spec) => why.has(spec)),
    skipped: ctx.specs.filter((spec) => !why.has(spec)),
    reason: null,
    why,
    ignored,
  };
}

/** Expression rationnelle Playwright (`testIgnore`) écartant ces specs. */
export function ignoreRegex(skipped: string[]): RegExp | undefined {
  if (skipped.length === 0) return undefined;
  const names = skipped.map((spec) => spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Ancré sur le nom seul : `testIgnore` est testé contre le chemin ABSOLU
  // (séparateurs et racine libres). String.raw : la classe `[/\\]` a besoin
  // de DEUX barres obliques inverses dans la source.
  return new RegExp(String.raw`(?:^|[/\\])(?:${names.join('|')})$`);
}
