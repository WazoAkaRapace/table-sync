/**
 * Graphe d'imports du monorepo — le moteur du périmètre E2E (e2e/scope/).
 *
 * Une spec ne déclare que ses RACINES (l'onglet qu'elle ouvre, la route API
 * qu'elle pilote — e2e/scope/manifest.ts) ; son périmètre est la fermeture
 * transitive de ces racines par les imports. Un helper déplacé, un composant
 * enfant extrait : rien à déclarer, l'import le rattache à sa spec.
 *
 * Le risque est l'inverse — une fermeture TROP PETITE (un changement
 * échapperait à sa spec) — aussi le scanner est volontairement large : regex
 * sur le texte brut (imports statiques, dynamiques, `export … from`,
 * `require`), faux positifs des commentaires acceptés (sur-inclusion = spec
 * jouée) ; seuls les imports `type` sont écartés (effacés à l'exécution, ils
 * ne pourraient que sur-inclure). Aucun `import.meta.glob`, aucun
 * alias de résolution dans le monorepo (vite.config.ts) : tout passe par des
 * chemins relatifs + `@table-sync/shared`.
 *
 * Pur fs + chemins relatifs à la racine du repo : ne connaît ni git ni
 * Playwright, pour rester testable par scripts/test-e2e-scope.ts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** L'univers que le périmètre connaît : tout ce que l'application exécute. */
export const CODE_ROOTS = ['apps/web/src', 'apps/api/src', 'packages/shared/src'] as const;

const SHARED_PACKAGE = '@table-sync/shared';

export interface Imports {
  /** Imports statiques : chargés avec le module. */
  static: string[];
  /** Imports dynamiques (`import('…')`, `require('…')`) : chunk à part. */
  dynamic: string[];
}

// ---------------------------------------------------------------------------
// Lecture des spécificateurs — regex sur le texte, jamais un parseur AST
// (TypeScript 7 n'a plus d'API JS ; le monorepo n'a pas de syntaxe exotique)
// ---------------------------------------------------------------------------

// `import … from 'x'`, `export … from 'x'`, multi-ligne compris. Le groupe
// `type` isole `import type … from` / `export type … from` : la langue garantit
// leur effacement à l'exécution — les suivre ne pourrait que sur-inclure.
const CLAUSE = /\b(import|export)\s+(type\s+)?[^'"`;]*?\bfrom\s*['"]([^'"\n]+)['"]/g;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]([^'"\n]+)['"]/g;
const SIDE_EFFECT = /\bimport\s*['"]([^'"\n]+)['"]/g;
const REQUIRE = /\brequire\s*\(\s*['"]([^'"\n]+)['"]/g;

function collect(source: string, re: RegExp, pick: (m: RegExpExecArray) => string): string[] {
  const out: string[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) out.push(pick(m));
  return out;
}

/** Spécificateurs d'imports d'un source TS/TSX (non résolus, bruts). */
export function parseImportSpecifiers(source: string): Imports {
  const stat = [
    ...collect(source, CLAUSE, (m) => (m[2] ? '' : m[3])).filter(Boolean),
    ...collect(source, SIDE_EFFECT, (m) => m[1]),
  ];
  const dyn = [
    ...collect(source, DYNAMIC_IMPORT, (m) => m[1]),
    ...collect(source, REQUIRE, (m) => m[1]),
  ];
  return { static: [...new Set(stat)], dynamic: [...new Set(dyn)] };
}

// ---------------------------------------------------------------------------
// L'axe web → API : les chemins d'API qu'un fichier web appelle, ramenés aux
// fichiers de routes qui les servent. Sans lui, une spec qui ouvre un onglet
// devrait énumérer à la main chaque route que cet onglet appelle — et
// l'inventaire de 2026-12 en a oublié (domain-spells, appelé par l'onglet
// Sorts, n'était la racine d'aucune spec).
// ---------------------------------------------------------------------------

// Côté web : tout littéral `/api/…` (axios : api.get(`/api/parties/${id}`)).
const WEB_API_LITERAL = /[`'"](\/api\/[^`'"?\s]*)/g;
// Côté API : `app.get('/parties/:id/encounters', …)` — préfixe /api posé au
// registration globale (server.ts), paramètres `:nom`.
const API_ROUTE =
  /\b(?:app|fastify|server)\.(?:get|post|put|patch|delete)\b(?:<[^>]*>)?\(\s*[`']([^`']+)[`']/g;

/**
 * `/api/parties/${partyId}` (web) et `/parties/:id` (API) → `/parties/:p` ;
 * un préfixe d'enregistrement (`/api` seul, `/api/auth`) perd son `/api`.
 */
export function normalizeApiPath(path: string, fromWeb: boolean): string {
  let out = path;
  if (fromWeb) out = out.replace(/^\/api(?=\/|$)/, '');
  return out
    .replace(/\$\{[^}]*\}/g, ':p')
    .replace(/:[A-Za-z_]+/g, ':p')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '');
}

/** Chemins d'API littéraux appelés par un source web (normalisés). */
export function parseWebApiCalls(source: string): string[] {
  return [...new Set(collect(source, WEB_API_LITERAL, (m) => normalizeApiPath(m[1], true)))];
}

/** Chemins déclarés par un fichier de routes (normalisés). */
export function parseApiRoutes(source: string): string[] {
  return [...new Set(collect(source, API_ROUTE, (m) => normalizeApiPath(m[1], false)))];
}

// ---------------------------------------------------------------------------
// Le graphe
// ---------------------------------------------------------------------------

function walk(root: string, dir: string, out: string[]): string[] {
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(root, rel, out);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

export class ImportGraph {
  private readonly sources = new Map<string, string>();
  private readonly cache = new Map<string, Imports>();
  private readonly apiCalls = new Map<string, string[]>();
  private routeIndex: Map<string, string[]> | null = null;

  constructor(
    /** Racine du repo sur le disque. */
    readonly root: string,
    /** Tous les fichiers sous CODE_ROOTS, relatifs à la racine du repo. */
    readonly files: Set<string>,
  ) {}

  /** Recense CODE_ROOTS (rien n'est lu : les sources le sont à la demande). */
  static load(root: string): ImportGraph {
    const all = new Set<string>();
    for (const dir of CODE_ROOTS) {
      // Racine absente (dépôt partiel) : rien à recenser, pas une erreur.
      if (!existsSync(path.join(root, dir))) continue;
      for (const f of walk(root, dir, [])) all.add(f);
    }
    return new ImportGraph(root, all);
  }

  has(file: string): boolean {
    return this.files.has(file);
  }

  /** Résout un spécificateur depuis le fichier qui l'écrit (null : hors univers). */
  resolve(fromFile: string, specifier: string): string | null {
    let base: string;
    if (specifier === SHARED_PACKAGE) {
      base = 'packages/shared/src/index';
    } else if (specifier.startsWith(`${SHARED_PACKAGE}/`)) {
      base = `packages/shared/src/${specifier.slice(SHARED_PACKAGE.length + 1)}`;
    } else if (specifier.startsWith('.')) {
      base = path.posix.join(path.posix.dirname(fromFile), specifier);
    } else {
      return null; // paquet npm : couvert par le verrou (package-lock.json)
    }
    // `./x` vise x.ts, x.tsx… ou le module d'un DOSSIER (x/index.ts) : un
    // import de dossier non résolu couperait une branche entière du graphe.
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
      `${base}.json`,
      `${base}.css`,
    ]) {
      if (this.files.has(candidate)) return candidate;
    }
    // Autre extension d'un fichier recensé (svg, png, woff2…) : le fichier
    // appartient à l'univers, il n'importe rien — on le rattache quand même.
    for (const file of this.files) {
      if (file.startsWith(`${base}.`)) return file;
    }
    return null;
  }

  private sourceOf(file: string): string {
    let text = this.sources.get(file);
    if (text === undefined) {
      text = '';
      if (this.files.has(file)) {
        try {
          text = readFileSync(path.join(this.root, file), 'utf8');
        } catch {
          text = ''; // Illisible : ni imports ni appels — le fichier reste sa propre racine.
        }
      }
      this.sources.set(file, text);
    }
    return text;
  }

  /** Texte d'un fichier de l'univers ('' s'il est absent ou illisible). */
  read(file: string): string {
    return this.sourceOf(file);
  }

  /** Fichiers de l'univers sous un préfixe, avec l'extension donnée. */
  filesUnder(prefix: string, extensions: RegExp): string[] {
    return [...this.files].filter((file) => file.startsWith(prefix) && extensions.test(file));
  }

  /** Imports résolus d'un fichier (mémoïsé). */
  importsOf(file: string): Imports {
    const cached = this.cache.get(file);
    if (cached) return cached;

    const raw = parseImportSpecifiers(this.sourceOf(file));
    const resolved: Imports = {
      static: this.resolveAll(file, raw.static),
      dynamic: this.resolveAll(file, raw.dynamic),
    };
    this.cache.set(file, resolved);
    return resolved;
  }

  private resolveAll(fromFile: string, specifiers: string[]): string[] {
    const out: string[] = [];
    for (const spec of specifiers) {
      const target = this.resolve(fromFile, spec);
      // Un chemin RELATIF qui ne résout rien est un import mort (vite/tsx
      // l'auraient déjà rejeté) — rien à rattacher.
      if (target) out.push(target);
    }
    return out;
  }

  /**
   * Fichiers de routes API qui servent les chemins d'API appelés en littéral
   * par ces fichiers web (web → API, voir parseWebApiCalls). L'appelant
   * ajoute leur fermeture : les routes d'un onglet suivent ses helpers.
   * Chemin appelé mais servi par aucun fichier déclaré : ignoré (la spec
   * garde ses racines `api` déclarées à la main — jamais l'inverse).
   */
  routesCalledBy(files: Iterable<string>): string[] {
    if (this.routeIndex === null) {
      this.routeIndex = new Map<string, string[]>();
      const prefixes = this.registrationPrefixes();
      for (const file of this.files) {
        if (!file.startsWith('apps/api/src/routes/') || !file.endsWith('.ts')) continue;
        const extra = prefixes.get(file) ?? '';
        for (const route of parseApiRoutes(this.sourceOf(file))) {
          const full = `${extra}${route === '/' ? '' : route}` || '/';
          const list = this.routeIndex.get(full);
          if (list) list.push(file);
          else this.routeIndex.set(full, [file]);
        }
      }
    }
    const out = new Set<string>();
    for (const file of files) {
      if (!file.startsWith('apps/web/src/') || !/\.tsx?$/.test(file)) continue;
      let calls = this.apiCalls.get(file);
      if (!calls) {
        calls = parseWebApiCalls(this.sourceOf(file));
        this.apiCalls.set(file, calls);
      }
      for (const call of calls) {
        for (const route of this.routeIndex.get(call) ?? []) out.add(route);
      }
    }
    return [...out].sort();
  }

  /**
   * Préfixe posé AU-DESSUS de `/api` à l'enregistrement d'un registrar
   * (server.ts : `app.register(authRoutes, { prefix: '/api/auth' })`), par
   * fichier de routes — la plupart n'en ont aucun (défaut `/api` tout seul).
   */
  private registrationPrefixes(): Map<string, string> {
    const out = new Map<string, string>();
    const server = this.sourceOf('apps/api/src/server.ts');
    const files = new Map<string, string>();
    for (const m of server.matchAll(
      /\bimport\s+(?:type\s+)?([\w\s{},]+?)\s+from\s+['"](\.[^'"]+)['"]/g,
    )) {
      const resolved = this.resolve('apps/api/src/server.ts', m[2]);
      if (!resolved?.startsWith('apps/api/src/routes/')) continue;
      // Import nommé (`import { authRoutes } from …`) ou défaut, sans les `type`.
      for (const name of m[1].replace(/[{}]/g, '').split(',')) {
        const local = name.replace(/^\s*type\s+/, '').trim();
        if (local) files.set(local, resolved);
      }
    }
    for (const m of server.matchAll(
      /\bapp\.register\(\s*(\w+)\s*,\s*\{\s*prefix:\s*['"]([^'"]+)['"]/g,
    )) {
      const file = files.get(m[1]);
      if (file) out.set(file, normalizeApiPath(m[2], true));
    }
    return out;
  }

  /**
   * Fermeture transitive (racines comprises). `dynamic: false` ne suit que
   * les imports statiques — c'est ainsi que le chrome de l'application est
   * dérivé de ses points d'entrée (main.tsx, App.tsx, la fiche) : les pages
   * que l'entrée SE CONTENTE de monter en lazy restent des racines de spec.
   * `stop` : des nœuds ni inclus ni explorés — ce qu'un shell « monte » sans
   * en être fait (les onglets), qui restent les racines de leurs propres specs.
   */
  closure(
    roots: Iterable<string>,
    { dynamic = true, stop }: { dynamic?: boolean; stop?: Set<string> } = {},
  ): Set<string> {
    const seen = new Set<string>();
    const stack = [...roots];
    while (stack.length > 0) {
      const file = stack.pop();
      if (file === undefined || seen.has(file) || stop?.has(file)) continue;
      seen.add(file);
      const imports = this.importsOf(file);
      for (const next of imports.static) stack.push(next);
      if (dynamic) for (const next of imports.dynamic) stack.push(next);
    }
    return seen;
  }
}
