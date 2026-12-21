/**
 * Selftest + gate du périmètre E2E (e2e/scope/) — npm run test-e2e-scope.
 *
 * Deux parties, même exit non-zero si un contrôle échoue :
 *
 *  1. UNITÉ — le moteur sur des entrées synthétiques : globs, lecture des
 *     imports (statique, dynamique, `import type` ignoré, multi-ligne), axe
 *     web → API (normalisation des chemins, préfixe d'enregistrement), cible
 *     explicite sur la ligne de commande, sélection (règles 1 à 5, fermeture
 *     des prérequis), lecture des fichiers changés (GitHub, remplacement
 *     manuel), locales (clés changées, fichiers qui les citent, défaut =
 *     suite entière) — jusqu'à la résolution de bout en bout sur un dépôt
 *     git miniature monté pour l'occasion.
 *
 *  2. GATE sur le VRAI repo — le manifeste est sain et complet : chaque spec
 *     a une entrée, chaque racine existe, chaque `requires` vise une spec, et
 *     tout fichier de code appartient à un périmètre — ou est déclaré SANS
 *     PÉRIMÈTRE (knownUncovered, ratchet shrink-only : une entrée désormais
 *     couverte par une fermeture, ou un fichier disparu, est refusée).
 *
 * Le gate tourne dans le job `validate` de la CI, AVANT le job e2e : un
 * fichier de code qu'aucune spec ne couvre y est nommé tout de suite, au lieu
 * de rejouer en silence la suite entière à chaque changement le concernant.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  normalizeApiPath,
  parseApiRoutes,
  parseImportSpecifiers,
  parseWebApiCalls,
  ImportGraph,
} from '../e2e/scope/graph.ts';
import { changedFiles, localChanges, repoRoot } from '../e2e/scope/changed.ts';
import { changedLocaleKeys, consumersOf, LOCALE_FILES } from '../e2e/scope/locale.ts';
import { MANIFEST, type Manifest, type SpecScope } from '../e2e/scope/manifest.ts';
import {
  buildScopeContext,
  ignoreRegex,
  matchesGlob,
  select,
  type ScopeContext,
} from '../e2e/scope/select.ts';
import { explicitTarget, listSpecs, resolveScope, SCOPE_ENV } from '../e2e/scope/resolve.ts';

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.error(
      `✗ ${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  } else {
    console.log(`✓ ${label}`);
  }
}
function truthy(label: string, cond: boolean, detail = '') {
  check(label, cond ? 'ok' : `ko ${detail}`.trim(), 'ok');
}

const ROOT = resolveRoot();
function resolveRoot(): string {
  const root = repoRoot();
  if (!root) throw new Error('Racine du repo introuvable — lancez depuis le repo.');
  return root;
}

// ===========================================================================
// 1. UNITÉ
// ===========================================================================

console.log('\n— Globs —');
truthy(
  '`apps/web/src/**/*.tsx` matche la racine',
  matchesGlob('apps/web/src/a.tsx', 'apps/web/src/**/*.tsx'),
);
truthy(
  '`apps/web/src/**/*.tsx` matche un sous-dossier',
  matchesGlob('apps/web/src/x/y/a.tsx', 'apps/web/src/**/*.tsx'),
);
truthy(
  '`apps/web/src/**/*.tsx` ne matche pas plus haut',
  !matchesGlob('apps/api/src/a.tsx', 'apps/web/src/**/*.tsx'),
);
truthy(
  '`apps/*/package.json` matche un workspace',
  matchesGlob('apps/web/package.json', 'apps/*/package.json'),
);
truthy(
  '`apps/*/package.json` refuse deux niveaux',
  !matchesGlob('apps/web/x/package.json', 'apps/*/package.json'),
);
truthy('`*` ne traverse pas les segments', !matchesGlob('a/b/c.md', 'a/*.md'));
truthy(
  'un point littéral est un point',
  matchesGlob('package.json', 'package.json') && !matchesGlob('packageXjson', 'package.json'),
);
truthy(
  '`**/*.d.ts` matche à la racine ET sous un dossier',
  matchesGlob('x.d.ts', '**/*.d.ts') && matchesGlob('a/b/x.d.ts', '**/*.d.ts'),
);

console.log('\n— Lecture des imports —');
check(
  'statique, dynamique, effet de bord, require',
  parseImportSpecifiers(`
    import a, { b, c } from './x.ts';
    import type { T } from './types.ts';
    export * from './re.ts';
    const m = await import(/* webpackChunkName: "y" */ './y.tsx');
    import './side.css';
    const z = require('./c.js');
  `),
  {
    static: ['./x.ts', './re.ts', './side.css'],
    dynamic: ['./y.tsx', './c.js'],
  },
);
check(
  'multi-ligne : un import, une arête',
  parseImportSpecifiers(
    `import {\n  alpha,\n  beta,\n} from './multi.ts';\nexport {\n  gamma\n} from './re2.ts';`,
  ),
  { static: ['./multi.ts', './re2.ts'], dynamic: [] },
);
check(
  '`export type … from` est effacé (aucune arête)',
  parseImportSpecifiers(`export type { Q } from './q.ts';`),
  {
    static: [],
    dynamic: [],
  },
);
truthy(
  'un spécificateur inline `type` reste une arête (conservateur)',
  parseImportSpecifiers(`import { type Only, value } from './v.ts';`).static.includes('./v.ts'),
);

console.log('\n— Axe web → API —');
check(
  'web : `/api/parties/${id}` → `/parties/:p`',
  normalizeApiPath('/api/parties/${partyId}', true),
  '/parties/:p',
);
check(
  'API : `/parties/:id` → `/parties/:p`',
  normalizeApiPath('/parties/:id', false),
  '/parties/:p',
);
check(
  'préfixe d enregistrement `/api/auth` → `/auth`',
  normalizeApiPath('/api/auth', true),
  '/auth',
);
check('slash final retiré', normalizeApiPath('/api/x/', true), '/x');
check(
  'littéraux web : interpolation, requête, doublon',
  parseWebApiCalls(
    "api.get(`/api/characters/${id}/spells`); api.post('/api/spells?search=a'); api.get(`/api/characters/${id}/spells`);",
  ),
  ['/characters/:p/spells', '/spells'],
);
check(
  'routes API : génériques, options, multi-ligne, verbes',
  parseApiRoutes(`
    app.get('/parties/:id/encounters', handler);
    app.post<{ a: string }>('/items', { schema }, handler);
    app.patch(
      '/characters/:id',
      async () => {}
    );
  `),
  ['/parties/:p/encounters', '/items', '/characters/:p'],
);

console.log('\n— Cible explicite (ligne de commande) —');
check('tir nu : pas de cible', explicitTarget(['test']), null);
check('options sans valeur : pas de cible', explicitTarget(['test', '--headed', '--list']), null);
check(
  'fichier nommé',
  explicitTarget(['test', 'e2e/spells.spec.ts']),
  'fichier(s) : e2e/spells.spec.ts',
);
check(
  'option à valeur : la valeur n est pas une cible',
  explicitTarget(['test', '--project', 'webkit', '--workers', '2']),
  null,
);
check('option=valeur', explicitTarget(['test', '--project=chromium']), null);
check('--grep', explicitTarget(['test', '--grep', 'fin de tour']), '--grep');
check('-g court', explicitTarget(['test', '-g', 'x']), '-g');
check('--grep=valeur', explicitTarget(['test', '--grep=x']), '--grep');
check('--ui', explicitTarget(['test', '--ui']), '--ui');
check('--debug', explicitTarget(['test', '-d']), '-d');
check('--last-failed', explicitTarget(['test', '--last-failed']), '--last-failed');
check('après `--` : pour les tests', explicitTarget(['test', '--', 'e2e/x.spec.ts']), null);

console.log('\n— Sélection (règles 1 à 5) —');
// Un univers synthétique : a n'appartient qu'à « a », shared à toutes.
const SPECS = ['a.spec.ts', 'b.spec.ts', 'c.spec.ts'];
function synthetic(over: Partial<ScopeContext> = {}): ScopeContext {
  return {
    specs: SPECS,
    scopes: new Map(),
    owners: new Map([
      ['apps/web/src/a.tsx', ['a.spec.ts']],
      ['apps/web/src/shared.tsx', SPECS],
    ]),
    requires: new Map([['b.spec.ts', ['c.spec.ts']]]),
    unlisted: [],
    appChrome: new Set(['apps/web/src/main.tsx']),
    ...over,
  };
}
const RULES: Manifest = {
  ...MANIFEST,
  scopes: {},
  global: [
    ['e2e/**', 'la suite E2E'],
    ['package-lock.json', 'verrou'],
  ],
  ignorable: ['**/*.md'],
  knownUncovered: [],
};
const names = (sel: { mode: string; selected: string[] }) => [sel.mode, sel.selected];
check('règle 4 — fichier d une spec', names(select(synthetic(), RULES, ['apps/web/src/a.tsx'])), [
  'scoped',
  ['a.spec.ts'],
]);
check(
  'règle 1 — spec modifiée (+ son prérequis)',
  names(select(synthetic(), RULES, ['e2e/b.spec.ts'])),
  ['scoped', ['b.spec.ts', 'c.spec.ts']],
);
check(
  'règle 4 — partagé par toutes = suite entière, dite',
  select(synthetic(), RULES, ['apps/web/src/shared.tsx']).reason,
  'apps/web/src/shared.tsx — partagé par toutes les specs',
);
check(
  'règle 2 — déclencheur global',
  select(synthetic(), RULES, ['package-lock.json']).reason,
  'package-lock.json — verrou',
);
check(
  'règle 2 — chrome de l application',
  select(synthetic(), RULES, ['apps/web/src/main.tsx']).mode,
  'full',
);
check(
  'règle 2 — la spec passe AVANT e2e/**',
  select(synthetic(), RULES, ['e2e/a.spec.ts']).mode,
  'scoped',
);
check('règle 3 — ignoré', names(select(synthetic(), RULES, ['README.md'])), ['scoped', []]);
check('rien changé', names(select(synthetic(), RULES, [])), ['scoped', []]);
check(
  'règle 4 — code hors périmètre → suite entière',
  select(synthetic(), RULES, ['apps/web/src/nouveau.tsx']).mode,
  'full',
);
check(
  'code déclaré SANS PÉRIMÈTRE → suite entière, raison dédiée',
  select(synthetic(), { ...RULES, knownUncovered: ['apps/web/src/nouveau.tsx'] }, [
    'apps/web/src/nouveau.tsx',
  ]).reason,
  'apps/web/src/nouveau.tsx — sans périmètre E2E déclaré',
);
check(
  'règle 5 — fichier inconnu → suite entière',
  select(synthetic(), RULES, ['outil.config.js']).reason,
  'outil.config.js — fichier inconnu du périmètre',
);
check(
  'spec hors manifeste : jouée par défaut',
  names(
    select(synthetic({ specs: [...SPECS, 'd.spec.ts'], unlisted: ['d.spec.ts'] }), RULES, [
      'apps/web/src/a.tsx',
    ]),
  ),
  ['scoped', ['a.spec.ts', 'd.spec.ts']],
);
check(
  'la fermeture des prérequis suit la chaîne',
  names(
    select(
      synthetic({
        requires: new Map([
          ['a.spec.ts', ['b.spec.ts']],
          ['b.spec.ts', ['c.spec.ts']],
        ]),
      }),
      RULES,
      ['apps/web/src/a.tsx'],
    ),
  ),
  ['scoped', ['a.spec.ts', 'b.spec.ts', 'c.spec.ts']],
);
check(
  'regex testIgnore : noms ancrés, échappés',
  ignoreRegex(['a.spec.ts', 'b.spec.ts'])?.source,
  '(?:^|[/\\\\])(?:a\\.spec\\.ts|b\\.spec\\.ts)$',
);
truthy(
  'regex testIgnore : matche un chemin absolu',
  ignoreRegex(['a.spec.ts'])!.test('/repo/e2e/a.spec.ts'),
);
truthy(
  'regex testIgnore : ne matche pas un suffixe',
  !ignoreRegex(['a.spec.ts'])!.test('/repo/e2e/xa.spec.ts'),
);
check('regex testIgnore : rien à écarter → undefined', ignoreRegex([]), undefined);

console.log('\n— Fichiers changés —');
const tmp = mkdtempSync(join(tmpdir(), 'ts-e2e-scope-'));
try {
  const list = join(tmp, 'changed.txt');
  writeFileSync(list, 'apps/web/src/a.tsx\n\ne2e/b.spec.ts\n');
  check(
    'E2E_CHANGED_FILES : remplacement manuel (lignes vides ignorées)',
    changedFiles(ROOT, { E2E_CHANGED_FILES: list }),
    {
      all: false,
      files: ['apps/web/src/a.tsx', 'e2e/b.spec.ts'],
      source: `E2E_CHANGED_FILES (${list})`,
      base: null,
    },
  );
  const event = (name: string, payload: unknown): NodeJS.ProcessEnv => {
    const path = join(tmp, `${name}.json`);
    writeFileSync(path, JSON.stringify(payload));
    return { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: path };
  };
  check(
    'GitHub — événement sans base (workflow_dispatch) : suite entière',
    changedFiles(ROOT, event('workflow_dispatch', {})),
    { all: true, why: 'événement « workflow_dispatch » : pas de base de comparaison' },
  );
  check(
    'GitHub — création de branche (before zéro) : suite entière',
    changedFiles(ROOT, event('push', { before: '0000000000000000000000000000000000000000' })),
    { all: true, why: 'création de branche — pas de « before » à comparer' },
  );
  const before = run('git', ['rev-parse', 'HEAD']);
  const push = changedFiles(ROOT, event('push', { before }));
  truthy(
    'GitHub — poussée : `before…HEAD` committé',
    !push.all && push.source.startsWith('poussée '),
    JSON.stringify(push),
  );
  const stale = changedFiles(
    ROOT,
    event('push', { before: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef' }),
  );
  truthy('GitHub — before inconnu : suite entière', stale.all, JSON.stringify(stale));
  const local = localChanges(ROOT, { E2E_BASE: 'HEAD' });
  truthy(
    'local — base = HEAD, arbre propre : liste vide, pas « tout »',
    !local.all,
    JSON.stringify(local),
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

function run(cmd: string, args: string[]): string {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

console.log('\n— Locales (clés changées → fichiers qui les citent) —');
check(
  'clés dont la valeur diffère (ajout, retrait, retouche)',
  changedLocaleKeys('{"a":{"b":"x","c":"y","d":"z"}}', '{"a":{"b":"x","c":"Y","e":"w"}}'),
  ['a.c', 'a.d', 'a.e'],
);
check('à l identique : rien', changedLocaleKeys('{"a":1}', '{"a":1}'), []);
check('JSON illisible : null', changedLocaleKeys('{', '{"a":1}'), null);
check('une liste est une valeur', changedLocaleKeys('{"l":["a"]}', '{"l":["a","b"]}'), ['l']);

const SRC = 'apps/web/src';
const sources = new Map<string, string>([
  [`${SRC}/a.tsx`, "const x = t('survie.titre');"],
  [`${SRC}/b.tsx`, 'const y = t(`survie.etats.fatigue.${level}`);'],
  [`${SRC}/c.tsx`, 'const z = t("traits.utilisations", { count });'],
  [`${SRC}/d.tsx`, "const w = t('survie.titre.long') + t('survie.');"],
]);
check('clé citée entre guillemets simples', consumersOf('survie.titre', sources), [`${SRC}/a.tsx`]);
check('clé citée entre guillemets doubles', consumersOf('traits.utilisations', sources), [
  `${SRC}/c.tsx`,
]);
check(
  'un pluriel remonte à sa tige (`_one` / `_other`)',
  consumersOf('traits.utilisations_one', sources),
  [`${SRC}/c.tsx`],
);
check(
  'clé dynamique : le préfixe cité suivi d un point',
  consumersOf('survie.etats.fatigue.3', sources),
  [`${SRC}/b.tsx`],
);
check('un préfixe plus court que la clé ne la désigne pas', consumersOf('survie.titre', sources), [
  `${SRC}/a.tsx`,
]);
check('rien ne la cite', consumersOf('inconnu.total', sources), []);

// Un dépôt git miniature : deux pages citent chacune une clé de la locale,
// deux specs les ouvrent. La locale change dans l ARBRE DE TRAVAIL (commits
// d amorce, puis retouches non commitées — comme chez le développeur).
const mini = mkdtempSync(join(tmpdir(), 'ts-e2e-scope-mini-'));
// Les listes manuelles vivent HORS du dépôt : un fichier non suivi s y
// ajouterait aux fichiers changés du mode local.
const lists = mkdtempSync(join(tmpdir(), 'ts-e2e-scope-lists-'));
try {
  const git = (args: string[]): string =>
    execFileSync('git', args, {
      cwd: mini,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  const put = (file: string, text: string): void => {
    mkdirSync(join(mini, file, '..'), { recursive: true });
    writeFileSync(join(mini, file), text);
  };
  git(['init', '-q']);
  const [FR] = LOCALE_FILES;
  const OLD = { a: { titre: 'Ancien', autre: 'X' } };
  put(FR, JSON.stringify(OLD, null, 2));
  put('apps/web/src/pages/A.tsx', "export const a = () => t('a.titre');");
  put('apps/web/src/pages/B.tsx', "export const b = () => t('a.autre');");
  put('e2e/a.spec.ts', '');
  put('e2e/b.spec.ts', '');
  git(['add', '.']);
  git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);

  const MINI: Manifest = {
    ...MANIFEST,
    shell: {
      app: { entries: ['apps/web/src/main.tsx'], mounted: [] },
      sheet: { entries: ['apps/web/src/pages/Sheet.tsx'], mounted: [] },
      gm: { entries: ['apps/web/src/pages/Gm.tsx'], mounted: [] },
    },
    scopes: {
      'a.spec.ts': { web: ['pages/A.tsx'] },
      'b.spec.ts': { web: ['pages/B.tsx'] },
    },
    global: [],
    ignorable: [],
    knownUncovered: [],
  };
  const BOTH = ['a.spec.ts', 'b.spec.ts'];
  const viaList = (env: NodeJS.ProcessEnv, files: string[]) => {
    const list = join(lists, 'list.txt');
    writeFileSync(list, `${files.join('\n')}\n`);
    return resolveScope({
      root: mini,
      env: { ...env, E2E_CHANGED_FILES: list },
      argv: ['test'],
      manifest: MINI,
    });
  };
  const outcome = (res: ReturnType<typeof resolveScope>) => [
    res.selection.mode,
    res.selection.selected,
    res.selection.reason,
    [...res.selection.why],
    res.notes,
  ];
  const verdict = (res: ReturnType<typeof resolveScope>) => outcome(res).slice(0, 3);
  const NOTE = ['i18n/locales/fr.json : 1 clé(s) → 1 fichier(s)'];
  const A_ONLY = [
    'scoped',
    ['a.spec.ts'],
    null,
    [['a.spec.ts', ['apps/web/src/pages/A.tsx']]],
    NOTE,
  ];

  put(FR, JSON.stringify({ a: { titre: 'Nouveau', autre: 'X' } }, null, 2));
  check(
    'locale + base : la spec de la page qui cite la clé changée, rien qu elle',
    outcome(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR])),
    A_ONLY,
  );
  check(
    'en local (arbre de travail, ancêtre commun pour base) : même verdict',
    outcome(
      resolveScope({ root: mini, env: { E2E_BASE: 'HEAD' }, argv: ['test'], manifest: MINI }),
    ),
    A_ONLY,
  );
  check('locale sans base de comparaison : suite entière', verdict(viaList({}, [FR])), [
    'full',
    BOTH,
    `${FR} — locale changée sans base de comparaison`,
  ]);
  check(
    'locale + fichier ordinaire : les deux verdicts se cumulent',
    outcome(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR, 'apps/web/src/pages/B.tsx'])),
    [
      'scoped',
      BOTH,
      null,
      [
        ['a.spec.ts', ['apps/web/src/pages/A.tsx']],
        ['b.spec.ts', ['apps/web/src/pages/B.tsx']],
      ],
      NOTE,
    ],
  );

  // Une clé qu AUCUN fichier ne cite (dynamique, servie d ailleurs) : on ne
  // parie pas qu elle n est affichée nulle part.
  put(FR, JSON.stringify({ ...OLD, zz: { inconnue: 'dyn' } }, null, 2));
  check(
    'clé changée citée par aucun fichier : suite entière',
    verdict(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR])),
    ['full', BOTH, `${FR} — clé « zz.inconnue » citée par aucun fichier connu`],
  );
  put(
    FR,
    JSON.stringify({ a: { titre: 'Nouveau', autre: 'X' }, zz: { inconnue: 'dyn' } }, null, 2),
  );
  check(
    'une clé sans consommateur l emporte sur les clés citées à côté',
    verdict(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR])),
    ['full', BOTH, `${FR} — clé « zz.inconnue » citée par aucun fichier connu`],
  );

  put(FR, `${JSON.stringify(OLD, null, 4)}\n`);
  check(
    'mise en forme seule : aucune clé changée, rien à jouer',
    outcome(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR])),
    ['scoped', [], null, [], ['i18n/locales/fr.json : aucune clé changée']],
  );
  put(FR, '{ oops');
  check(
    'locale devenue illisible : suite entière',
    verdict(viaList({ E2E_CHANGED_BASE: 'HEAD' }, [FR])),
    ['full', BOTH, `${FR} — ancien ou nouveau contenu illisible`],
  );
} finally {
  rmSync(mini, { recursive: true, force: true });
  rmSync(lists, { recursive: true, force: true });
}

// ===========================================================================
// 2. GATE — le manifeste sur le vrai repo
// ===========================================================================

console.log('\n— Manifeste : intégrité —');
const graph = ImportGraph.load(ROOT);
const specs = listSpecs(ROOT);
const ctx = buildScopeContext(graph, MANIFEST, specs);

check('toutes les specs ont une entrée (le défaut les jouerait à chaque tir)', ctx.unlisted, []);
const orphanEntries = Object.keys(MANIFEST.scopes).filter((spec) => !specs.includes(spec));
check('aucune entrée ne vise une spec inexistante', orphanEntries, []);
const roots = (scope: SpecScope): [string, string][] => [
  ...(scope.sheet ?? []).map((file): [string, string] => ['sheet', `apps/web/src/${file}`]),
  ...(scope.gm ?? []).map((file): [string, string] => ['gm', `apps/web/src/${file}`]),
  ...(scope.web ?? []).map((file): [string, string] => ['web', `apps/web/src/${file}`]),
  ...(scope.api ?? []).map((file): [string, string] => ['api', `apps/api/src/routes/${file}`]),
  ...(scope.files ?? []).map((file): [string, string] => ['files', file]),
];
const badRoots = Object.entries(MANIFEST.scopes).flatMap(([spec, scope]) =>
  roots(scope)
    .filter(([, file]) => (graph.has(file) ? false : !existsSync(join(ROOT, file))))
    .map(([kind, file]) => `${spec} ${kind}: ${file}`),
);
check('chaque racine existe (graphe ou disque)', badRoots, []);
const badRequires = Object.entries(MANIFEST.scopes).flatMap(([spec, scope]) =>
  (scope.requires ?? []).filter((need) => !specs.includes(need)).map((need) => `${spec} → ${need}`),
);
check('chaque `requires` vise une spec existante', badRequires, []);
truthy(
  'shells : entrées et montés existent',
  [
    ...MANIFEST.shell.app.entries,
    ...MANIFEST.shell.sheet.entries,
    ...MANIFEST.shell.gm.entries,
  ].every((file) => graph.has(file)) &&
    [
      ...MANIFEST.shell.app.mounted,
      ...MANIFEST.shell.sheet.mounted,
      ...MANIFEST.shell.gm.mounted,
    ].every((file) => graph.has(`apps/web/src/${file}`)),
);
// Un widget monté par App mais resté dans le chrome : plus aucune spec ne
// pourrait le cibler seul (règle 2 avant règle 4) — il viderait le périmètre.
const mountedButChrome = MANIFEST.shell.app.mounted.filter((file) =>
  ctx.appChrome.has(`apps/web/src/${file}`),
);
check('shells : ce qu App monte n est PAS le chrome de l application', mountedButChrome, []);
const globalPatterns = MANIFEST.global.filter(([pattern]) => !pattern).length;
truthy(
  'les déclencheurs globaux portent une raison',
  MANIFEST.global.every(([, why]) => why.length > 0) && globalPatterns === 0,
);

console.log('\n— Manifeste : le chrome dérivé —');
truthy(
  'chrome de l application : sync.tsx, i18n/index.ts, index.css',
  ['apps/web/src/sync.tsx', 'apps/web/src/i18n/index.ts', 'apps/web/src/index.css'].every((f) =>
    ctx.appChrome.has(f),
  ),
);
truthy(
  'import de DOSSIER résolu (`./i18n` → i18n/index.ts, lu par App.tsx)',
  graph.importsOf('apps/web/src/App.tsx').static.includes('apps/web/src/i18n/index.ts'),
);
// Ce que le chrome APPELLE est chrome : la session (auth.tsx, api.ts →
// /auth/me, /auth/token) et le bandeau de concentration (→ /characters/:id)
// tournent sur toute page — lus des seules racines des specs, ces routes
// n’étaient possédées que par 23 à 43 specs sur 48.
truthy(
  'chrome de l application : les routes qu il appelle, et leurs helpers',
  ['apps/api/src/routes/auth.ts', 'apps/api/src/routes/characters/sheet.ts'].every((f) =>
    ctx.appChrome.has(f),
  ) && !ctx.appChrome.has('apps/api/src/routes/monsters.ts'),
);
truthy(
  'chrome de la fiche : le direct du combat appelle les rencontres — la route suit',
  (ctx.scopes.get('description.spec.ts') ?? new Set<string>()).has(
    'apps/api/src/routes/combat/encounters.ts',
  ),
);
truthy(
  'chrome de l application : PAS les pages lazy',
  !ctx.appChrome.has('apps/web/src/pages/CombatPage.tsx') &&
    !ctx.appChrome.has('apps/web/src/pages/AccountPage.tsx'),
);
const sheetChrome = ctx.scopes.get('navigation.spec.ts') ?? new Set<string>();
truthy(
  'chrome de la fiche : barre d onglets, bandeau, rail — pas les onglets',
  [
    'apps/web/src/pages/character/SheetTabBar.tsx',
    'apps/web/src/components/CharacterStateBand.tsx',
    'apps/web/src/components/InitiativeStrip.tsx',
  ].every((f) => sheetChrome.has(f)) &&
    !sheetChrome.has('apps/web/src/pages/CharacterSpellsTab.tsx'),
);
const spells = ctx.scopes.get('spells.spec.ts') ?? new Set<string>();
truthy(
  'fermeture : l onglet Sorts emporte sa feuille de lancer (import dynamique)',
  spells.has('apps/web/src/components/CastSpellSheet.tsx') &&
    spells.has('apps/web/src/components/TargetPickerSheet.tsx'),
);
truthy(
  'axe web → API : l onglet Sorts emporte la route domain-spells qu il appelle',
  spells.has('apps/api/src/routes/domain-spells.ts'),
);

console.log('\n— Manifeste : couverture —');
// Un import du monorepo qui ne résout rien est une ARÊTE PERDUE : tout ce
// qu'il porte sort des périmètres en silence (un import de dossier, un second
// paquet `@table-sync/*`, un alias) — le gate le nomme tout de suite. Elle se
// lit sur le TEXTE : importsOf ne garde que les cibles résolues.
const lostEdges = new Map<string, string[]>();
for (const file of graph.files) {
  if (!/\.tsx?$/.test(file)) continue;
  const raw = parseImportSpecifiers(graph.read(file));
  for (const specifier of [...raw.static, ...raw.dynamic]) {
    const inMonorepo = specifier.startsWith('.') || specifier.startsWith('@table-sync/');
    if (inMonorepo && graph.resolve(file, specifier) === null) {
      const list = lostEdges.get(specifier) ?? [];
      list.push(file);
      lostEdges.set(specifier, list);
    }
  }
}
check(
  'aucun import du monorepo sans cible (arête perdue = périmètre trop petit)',
  [...lostEdges].map(([specifier, files]) => `${specifier} ← ${files[0]}`).sort(),
  [],
);
const universe = new Set<string>(ctx.appChrome);
for (const set of ctx.scopes.values()) for (const file of set) universe.add(file);
const uncovered = [...graph.files]
  .filter((file) => !universe.has(file))
  .filter((file) => !MANIFEST.global.some(([pattern]) => matchesGlob(file, pattern)))
  .filter((file) => !MANIFEST.ignorable.some((pattern) => matchesGlob(file, pattern)))
  .sort();
check(
  'tout fichier de code sans périmètre est déclaré (knownUncovered)',
  uncovered,
  MANIFEST.knownUncovered,
);

console.log('\n— Résolution de bout en bout (E2E_CHANGED_FILES) —');
const tmp2 = mkdtempSync(join(tmpdir(), 'ts-e2e-scope-'));
try {
  const via = (files: string[], argv: string[] = ['test']) => {
    const list = join(tmp2, 'list.txt');
    writeFileSync(list, `${files.join('\n')}\n`);
    const env = { E2E_CHANGED_FILES: list };
    delete process.env[SCOPE_ENV];
    return resolveScope({ root: ROOT, env, argv });
  };
  const short = (sel: { mode: string; selected: string[]; reason: string | null }) => [
    sel.mode,
    sel.selected,
    sel.reason,
  ];
  check(
    'un verdict de l écran de table → table-screen + wake-lock',
    short(via(['apps/web/src/pages/table/verdict/cloth.ts']).selection),
    ['scoped', ['table-screen.spec.ts', 'wake-lock.spec.ts'], null],
  );
  check('le journal → sa spec, rien que lui', short(via(['CHANGELOG.json']).selection), [
    'scoped',
    ['changelog.spec.ts'],
    null,
  ]);
  check('docs seules → rien à jouer', short(via(['docs/plan/x.md', 'AGENTS.md']).selection), [
    'scoped',
    [],
    null,
  ]);
  check('verrou → suite entière', short(via(['package-lock.json']).selection), [
    'full',
    specs,
    'package-lock.json — verrou des dépendances',
  ]);
  check('une spec modifiée → elle-même', short(via(['e2e/spells.spec.ts']).selection), [
    'scoped',
    ['spells.spec.ts'],
    null,
  ]);
  check(
    'cible explicite → périmètre contourné',
    resolveScope({ root: ROOT, env: {}, argv: ['test', 'e2e/spells.spec.ts'] }).forced,
    'cible explicite (fichier(s) : e2e/spells.spec.ts)',
  );
  check(
    'E2E_SCOPE=all → périmètre contourné',
    resolveScope({ root: ROOT, env: { E2E_SCOPE: 'all' }, argv: ['test'] }).forced,
    'E2E_SCOPE=all — suite entière demandée',
  );
} finally {
  rmSync(tmp2, { recursive: true, force: true });
}

// ===========================================================================

console.log(
  `\n${specs.length} specs, ${ctx.appChrome.size} fichiers de chrome d'application, ${MANIFEST.knownUncovered.length} fichiers déclarés sans périmètre.`,
);
if (failures > 0) {
  console.error(`\n${failures} échec(s)`);
  // Les situations d'un contributeur, dites en clair : quoi faire, où.
  const list = (files: string[]): string => files.map((file) => `      ${file}`).join('\n');
  if (ctx.unlisted.length > 0) {
    console.error(
      [
        '',
        '→ Spec sans périmètre déclaré :',
        list(ctx.unlisted),
        '  Ajoutez une entrée `scopes["<nom>.spec.ts"]` dans e2e/scope/manifest.ts, avec pour',
        '  racines ce que la spec ouvre et pilote réellement (sheet, gm, web, api, files).',
      ].join('\n'),
    );
  }
  const undeclared = uncovered.filter((file) => !MANIFEST.knownUncovered.includes(file));
  if (undeclared.length > 0) {
    console.error(
      [
        '',
        '→ Fichier de code qu’aucune spec n’exerce :',
        list(undeclared),
        '  Rattachez-le à une spec (racine `web`, `api` ou `files` de e2e/scope/manifest.ts — ou',
        '  laissez l’import d’un fichier déjà rattaché le faire) ; sans spec pour le couvrir,',
        '  déclarez-le dans `knownUncovered` : un changement le concernant jouera la suite entière.',
      ].join('\n'),
    );
  }
  const stale = MANIFEST.knownUncovered.filter((file) => !uncovered.includes(file));
  if (stale.length > 0) {
    console.error(
      [
        '',
        '→ Entrée `knownUncovered` périmée (désormais couverte par une spec, ou disparue) :',
        list(stale),
        '  Retirez-la : ce ratchet ne peut que descendre.',
      ].join('\n'),
    );
  }
  if (lostEdges.size > 0) {
    console.error(
      [
        '',
        '→ Import du monorepo sans cible (une arête perdue = un périmètre trop petit) :',
        ...[...lostEdges].map(([specifier, files]) => `      ${specifier} ← ${files[0]}`),
        '  Corrigez le spécificateur, ou apprenez-lui sa forme à ImportGraph.resolve',
        '  (e2e/scope/graph.ts).',
      ].join('\n'),
    );
  }
  process.exit(1);
}
console.log('Tous les contrôles du périmètre E2E passent.');
