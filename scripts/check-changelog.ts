#!/usr/bin/env tsx
/**
 * Gate changelog — modes :
 *   --check-format    : schéma, phrases, unicité versions/sha, ordre antichronologique
 *   --check-pending   : une entrée en attente (version:null) est exigée SI la PR
 *                       change l'application — au moins un fichier sous apps/,
 *                       packages/ ou data/. Liste des fichiers : env PR_FILES
 *                       (posée par ci-test.yml), sinon le commit HEAD.
 *   --check-version V : une entrée porte la version V
 *   --selftest        : fixtures internes (tourne en CI)
 *
 * Le contrat complet vit dans .github/skills/changelog/SKILL.md.
 * Versionnement calver YYYY.MM.DD (suffixe -2, -3… si plusieurs versions le
 * même jour) : l'auteur pose "version": null, le workflow Release (tag) pose
 * le numéro sur tout le lot en attente. Fusionner une PR ne release rien.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { continuityErrors } from './changelog-continuity.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const FILE = resolve(ROOT, 'CHANGELOG.json');

type Entry = {
  version: string | null;
  sha: string | null;
  date: string;
  title: string;
  items: string[];
};

const SHA_RE = /^[0-9a-f]{7,8}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VER_RE = /^\d{4}\.\d{2}\.\d{2}(-\d+)?$/;

function fmtErrors(raw: unknown): string[] {
  const errs: string[] = [];
  if (!Array.isArray(raw)) return ['CHANGELOG.json doit être un tableau JSON.'];
  if (raw.length === 0) errs.push('CHANGELOG.json est vide — chaque version doit y figurer.');
  const versions = new Set<string>();
  const shaOwners = new Map<string, string>();
  let prevDate = '';
  raw.forEach((e, i) => {
    const where = `entrée ${i}`;
    if (typeof e !== 'object' || e === null) {
      errs.push(`${where} : doit être un objet.`);
      return;
    }
    const { version, sha, date, title, items } = e as Record<string, unknown>;
    // version: calver OU null (entrée en attente du versionnement par tag)
    if (version === null) {
      if (sha !== null) errs.push(`${where} : une entrée version:null doit avoir sha:null.`);
    } else if (typeof version !== 'string' || !VER_RE.test(version)) {
      errs.push(
        `${where} : version invalide (« ${String(version)} », calver YYYY.MM.DD ou null attendu).`,
      );
    } else if (versions.has(version)) {
      errs.push(`${where} : version ${version} déjà présente.`);
    } else versions.add(version);
    if (sha !== null && (typeof sha !== 'string' || !SHA_RE.test(sha))) {
      errs.push(`${where} : sha invalide (« ${String(sha)} », 7-8 hex ou null avant release).`);
    } else if (typeof sha === 'string') {
      // Un LOT de release (flux par tag) partage légitimement le sha du tag :
      // toutes les entrées du même JOUR-CALVER peuvent le porter — même si
      // leurs PR ont fusionné des jours différents (la « date » de l'entrée
      // est la date de merge, PAS la date du tag). Un sha répété sur des
      // jours-calver DIFFÉRENTS reste une erreur (double-stamp).
      const day =
        typeof version === 'string' && VER_RE.test(version) ? version.replace(/-\d+$/, '') : null;
      const seen = shaOwners.get(sha);
      if (day !== null && seen !== undefined && seen !== day) {
        errs.push(`${where} : sha ${sha} déjà présent (jour ${seen}).`);
      } else if (day !== null) {
        shaOwners.set(sha, day);
      }
    }
    if (typeof date !== 'string' || !DATE_RE.test(date)) {
      errs.push(`${where} : date invalide (YYYY-MM-DD attendu).`);
    } else if (prevDate && date > prevDate) {
      errs.push(`${where} : ordre non antichronologique (${date} après ${prevDate}).`);
    } else prevDate = date;
    if (typeof title !== 'string' || title.trim().length < 3) {
      errs.push(`${where} : title trop court (2-5 mots attendus).`);
    }
    if (!Array.isArray(items) || items.length === 0) {
      errs.push(`${where} : items doit contenir au moins une puce.`);
    } else {
      items.forEach((it, j) => {
        if (typeof it !== 'string') errs.push(`${where} puce ${j} : doit être une chaîne.`);
        else if (!/^[A-ZÀÂÇÉÈÊËÎÏÔÙÛÜŒ]/.test(it))
          errs.push(`${where} puce ${j} : commence par une majuscule.`);
        else if (!/[.!?]$/.test(it)) errs.push(`${where} puce ${j} : doit finir par un point.`);
        else if (it.length > 140)
          errs.push(`${where} puce ${j} : trop longue (${it.length} car., 140 max).`);
      });
    }
  });
  // Continuité des numéros de versions par jour (base, -2, -3… sans trou) :
  // les entrées versionnées sont groupées par préfixe calver.
  if (Array.isArray(raw)) errs.push(...continuityErrors(raw as Entry[]));
  return errs;
}

function selftest(): number {
  const mk = (version: string | null, sha: string | null = 'a1b2c3d', date = '2026-10-15') => ({
    version,
    sha,
    date,
    title: 'ok titre',
    items: ['Une phrase simple.'],
  });
  const cases: { name: string; raw: unknown; expectErrors: boolean }[] = [
    { name: 'valide', raw: [mk('2026.10.15')], expectErrors: false },
    { name: 'sha null avant merge', raw: [mk('2026.10.15', null)], expectErrors: false },
    {
      name: 'entrée en attente (version null)',
      raw: [mk(null, null), mk('2026.10.15')],
      expectErrors: false,
    },
    { name: 'en attente avec sha (interdit)', raw: [mk(null, 'a1b2c3d')], expectErrors: true },
    {
      name: 'sha partagé dans un lot du même jour (flux tag)',
      raw: [mk('2026.10.30', 'a1b2c3d'), mk('2026.10.30-2', 'a1b2c3d')],
      expectErrors: false,
    },
    {
      name: 'sha partagé au sein du lot, PR fusionnées des jours différents',
      raw: [mk('2026.11.07-2', 'a1b2c3d', '2026-11-07'), mk('2026.11.07', 'a1b2c3d', '2026-11-03')],
      expectErrors: false,
    },
    {
      name: 'sha dupliqué sur deux jours (double-stamp)',
      raw: [mk('2026.10.30', 'a1b2c3d'), mk('2026.10.28', 'a1b2c3d', '2026-10-28')],
      expectErrors: true,
    },
    {
      name: 'version dupliquée',
      raw: [mk('2026.10.15'), mk('2026.10.15', 'e4f5a6b')],
      expectErrors: true,
    },
    { name: 'calver invalide', raw: [mk('v1.2.3')], expectErrors: true },
    {
      name: 'ordre remontant',
      raw: [mk('2026.10.14', 'a1b2c3d', '2026-10-14'), mk('2026.10.15', 'e4f5a6b')],
      expectErrors: true,
    },
    {
      name: 'suffixe même jour',
      raw: [mk('2026.10.15'), mk('2026.10.15-2', 'e4f5a6b')],
      expectErrors: false,
    },
    {
      name: 'jour complet multi-lots (base, -2, -3, -4)',
      raw: [
        mk('2026.10.15-4', 'a1b2c3d'),
        mk('2026.10.15-3', 'a1b2c3d'),
        mk('2026.10.15-2', 'a1b2c3d'),
        mk('2026.10.15', 'a1b2c3d'),
      ],
      expectErrors: false,
    },
    {
      name: 'trou dans le jour (base, -2, -4)',
      raw: [mk('2026.10.15'), mk('2026.10.15-2', 'e4f5a6b'), mk('2026.10.15-4', 'b7c8d9e')],
      expectErrors: true,
    },
    {
      name: 'suffixe -1 interdit',
      raw: [mk('2026.10.15'), mk('2026.10.15-1', 'e4f5a6b')],
      expectErrors: true,
    },
    {
      name: 'suffixe -0 interdit (se ferait passer pour la base)',
      raw: [mk('2026.10.15-0', 'e4f5a6b')],
      expectErrors: true,
    },
    {
      name: 'base du jour absente',
      raw: [mk('2026.10.15-2', 'e4f5a6b'), mk('2026.10.15-3', 'a1b2c3d')],
      expectErrors: true,
    },
    {
      name: 'jour non contigu (refermé plus bas)',
      raw: [
        mk('2026.10.30', 'a1b2c3d', '2026-10-30'),
        mk('2026.10.28', 'e4f5a6b', '2026-10-28'),
        mk('2026.10.30-2', 'b7c8d9e', '2026-10-30'),
      ],
      expectErrors: true,
    },
    {
      name: 'puce sans point',
      raw: [{ ...mk('2026.10.15'), items: ['Sans point'] }],
      expectErrors: true,
    },
    { name: 'items vide', raw: [{ ...mk('2026.10.15'), items: [] }], expectErrors: true },
  ];
  let fail = 0;
  for (const c of cases) {
    const errs = fmtErrors(c.raw);
    const pass = c.expectErrors ? errs.length > 0 : errs.length === 0;
    if (!pass) fail++;
    console.log(`${pass ? '✓' : '✗'} selftest ${c.name}${errs.length ? ` (${errs[0]})` : ''}`);
  }
  // Périmètre du gate PR : l'entrée n'est exigée que pour un changement de
  // l'APPLICATION (apps/, packages/, data/) — voir scopeOf().
  const scopeCases: { name: string; files: string[]; expect: Scope }[] = [
    {
      name: 'un fichier de apps/ exige une entrée',
      files: ['apps/web/src/App.tsx'],
      expect: 'app-change',
    },
    {
      name: 'un fichier de packages/ exige une entrée',
      files: ['packages/shared/src/index.ts'],
      expect: 'app-change',
    },
    {
      name: 'une donnée du jeu (data/) exige une entrée',
      files: ['data/monsters-seed.json'],
      expect: 'app-change',
    },
    {
      name: 'l’application aux côtés de fichiers hors application : entrée exigée',
      files: ['README.md', 'docs/plan.md', 'apps/api/src/server.ts'],
      expect: 'app-change',
    },
    {
      name: 'documentation Markdown dans apps/ : pas d’entrée',
      files: ['apps/web/ARCHITECTURE.md', 'apps/web/DESIGN.md', 'README.md'],
      expect: 'no-app-change',
    },
    {
      name: 'outillage, CI, docs, site, e2e, racine : pas d’entrée',
      files: [
        '.github/workflows/ci-test.yml',
        'scripts/check-changelog.ts',
        'docs/push-notifications.md',
        'site/index.html',
        'e2e/inventory.spec.ts',
        'README.md',
        'CONTRIBUTING.md',
        'AGENTS.md',
        'LICENSE',
        'CREDITS.md',
        'Dockerfile.api',
        'nginx.conf',
        'package.json',
        'package-lock.json',
        'CHANGELOG.json',
      ],
      expect: 'no-app-change',
    },
    {
      name: 'préfixe ressemblant (appstore/, database/, packages-lock.json) : hors application',
      files: ['appstore/x.ts', 'database/x.json', 'packages-lock.json'],
      expect: 'no-app-change',
    },
    {
      name: 'bump de dépendance workspace deps-only (PR dependabot) : pas d’entrée',
      files: ['apps/api/package.json', 'package-lock.json'],
      expect: 'no-app-change',
    },
    {
      name: 'bump groupé racine + web deps-only : pas d’entrée',
      files: ['apps/web/package.json', 'package.json', 'package-lock.json'],
      expect: 'no-app-change',
    },
    {
      name: 'code applicatif + manifest (feature avec nouvelle dep) : entrée exigée',
      files: ['apps/web/src/routes/inventory.ts', 'apps/web/package.json', 'package-lock.json'],
      expect: 'app-change',
    },
    {
      name: 'lockfile workspace (packages/shared/package-lock.json) : pas d’entrée',
      files: ['packages/shared/package-lock.json'],
      expect: 'no-app-change',
    },
    {
      name: 'liste vide : périmètre indéterminé (rien n’est exempté)',
      files: [],
      expect: 'unknown',
    },
  ];
  for (const c of scopeCases) {
    const pass = scopeOf(c.files) === c.expect;
    if (!pass) fail++;
    console.log(`${pass ? '✓' : '✗'} selftest périmètre ${c.name}`);
  }
  return fail;
}

/** Commits du bot exemptés des gates PR (stamp, release). */
function botCommitted(): boolean {
  const subjects = execSync('git log -1 --format=%s', { cwd: ROOT }).toString().trim();
  if (/^\[?changelog-(stamp|release)\]?|^changelog:|^\[skip ci\]/i.test(subjects)) {
    console.log(`✓ Commit « ${subjects} » exempté.`);
    return true;
  }
  return false;
}

/** Fichiers dont la modification est un changement de L'APPLICATION : le code
 * des deux apps, le moteur de règles partagé, les données du jeu. Tout le
 * reste (outillage, CI, documentation, site de présentation, e2e, config et
 * dépendances — à la racine COMME dans les workspaces) n'a rien à dire à un
 * joueur — le lecteur du journal en est un. La documentation Markdown n'en
 * fait jamais partie, où qu'elle vive (apps/web/ARCHITECTURE.md,
 * apps/web/DESIGN.md…). Le contrat : .github/skills/changelog/SKILL.md. */
const APP_PATH_RE = /^(apps|packages|data)\//;
const DOC_RE = /\.md$/i;
/** Manifests et lockfiles de dépendances (racine ou workspace) : un bump de
 * dépendance n'est pas un changement applicatif — le PR ne peut pas porter
 * d'entrée (bot) et ne dit rien au joueur. Une PR qui CHANGE du code garde
 * un fichier applicatif détectable, l'exemption ne s'applique donc qu'aux
 * PR ne touchant QUE ces fichiers (deps-only). */
const DEP_FILE_RE =
  /^(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$|^\/?(apps|packages)\/[^/]+\/(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/;

function appFiles(files: string[]): string[] {
  return files.filter((f) => APP_PATH_RE.test(f) && !DOC_RE.test(f) && !DEP_FILE_RE.test(f));
}

type Scope = 'app-change' | 'no-app-change' | 'unknown';

/** Périmètre d'une liste de fichiers : `'app-change'` (entrée exigée),
 * `'no-app-change'` (exemptée) ou `'unknown'` (liste vide : on ne sait pas ce
 * que contient la PR — rien n'est exempté). */
function scopeOf(files: string[]): Scope {
  if (files.length === 0) return 'unknown';
  return appFiles(files).length > 0 ? 'app-change' : 'no-app-change';
}

/** Périmètre de la PR : `'app-change'` (entrée exigée), `'no-app-change'`
 * (exemptée) ou `'unknown'` (liste des fichiers illisible ou vide — le gate ne
 * doit alors rien exempter).
 *
 * En CI, HEAD est le commit de merge test de GitHub : la liste des fichiers de
 * la PR arrive par env PR_FILES (tableau JSON des chemins, posé par ci-test.yml
 * depuis l'API, paginée). Hors CI, on regarde les fichiers du commit HEAD. */
function prScope(): Scope {
  const envFiles = process.env.PR_FILES;
  let files: string[];
  let source: string;
  if (envFiles) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(envFiles);
    } catch {
      /* JSON invalide : traité comme illisible ci-dessous */
    }
    if (!Array.isArray(parsed) || !parsed.every((f) => typeof f === 'string')) {
      console.error('✗ PR_FILES illisible (tableau JSON de chemins attendu).');
      return 'unknown';
    }
    files = parsed as string[];
    source = 'liste des fichiers de la PR';
  } else {
    files = execSync('git show --name-only --format= HEAD', { cwd: ROOT })
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean);
    source = 'fichiers du commit HEAD';
  }
  const scope = scopeOf(files);
  if (scope === 'unknown') {
    console.error(`✗ Aucun fichier lu (${source}) — périmètre indéterminé.`);
    return 'unknown';
  }
  if (scope === 'app-change') return scope;
  console.log(
    `✓ Aucun fichier de l’application (${source} : ${files.length} fichier(s), rien de livré sous apps/, packages/ ni data/) — entrée non requise.`,
  );
  return 'no-app-change';
}

function main(): number {
  const args = process.argv.slice(2);
  if (args.includes('--selftest')) {
    const f = selftest();
    console.log(f === 0 ? 'selftest OK' : `${f} échec(s) selftest`);
    return f === 0 ? 0 : 1;
  }
  const raw: unknown = JSON.parse(readFileSync(FILE, 'utf8'));
  if (args.includes('--check-format')) {
    const errs = fmtErrors(raw);
    if (errs.length) {
      console.error(
        `✗ Format changelog — ${errs.length} problème(s) :\n${errs.map((e) => `  - ${e}`).join('\n')}`,
      );
      return 1;
    }
    console.log(`✓ Format changelog (${(raw as Entry[]).length} entrée(s)).`);
  }
  const pIdx = args.indexOf('--check-pending');
  if (pIdx !== -1) {
    // Mode PR (flow par tag) : le tip de la PR doit ajouter AU MOINS une
    // entrée en attente (version:null) dès que la PR change l'application
    // (apps/, packages/, data/ — hors documentation Markdown). Exemptés : les
    // commits du bot et les PR sans fichier de l'application.
    if (botCommitted()) return 0;
    const scope = prScope();
    if (scope === 'unknown') {
      console.error(
        '✗ Périmètre de la PR indéterminé — rien n’est exempté, une entrée en attente est exigée.',
      );
      return 1;
    }
    if (scope === 'no-app-change') return 0;
    const pending = (Array.isArray(raw) ? (raw as Entry[]) : []).filter((e) => e.version === null);
    if (pending.length === 0) {
      console.error(
        '✗ Aucune entrée changelog en attente alors que la PR change l’application (fichiers sous apps/, packages/ ou data/) — ajoute une entrée "version": null en tête de CHANGELOG.json (voir .github/skills/changelog/SKILL.md).',
      );
      return 1;
    }
    console.log(`✓ ${pending.length} entrée(s) changelog en attente (« ${pending[0].title} »…).`);
  }
  const vIdx = args.indexOf('--check-version');
  if (vIdx !== -1) {
    const want = args[vIdx + 1];
    if (!want) {
      console.error('Usage : --check-version <version>');
      return 1;
    }
    const entries = Array.isArray(raw) ? (raw as Entry[]) : [];
    if (botCommitted()) return 0;
    const hit = entries.find((e) => e.version === want);
    if (!hit) {
      console.error(
        `✗ Aucune entrée changelog pour la version ${want} — ajoute-la dans CHANGELOG.json (voir .github/skills/changelog/SKILL.md).`,
      );
      return 1;
    }
    console.log(`✓ Entrée changelog présente pour ${want} (« ${hit.title} »).`);
  }
  if (!args.includes('--check-format') && pIdx === -1 && vIdx === -1) {
    console.error(
      'Usage : check-changelog.ts --check-format | --check-pending | --check-version <v> | --selftest',
    );
    return 1;
  }
  return 0;
}

process.exit(main());
