/**
 * Fichiers changés — d'où vient la liste que le périmètre classe (e2e/scope/
 * select.ts). Trois sources, dans l'ordre de priorité :
 *
 *  — `E2E_CHANGED_FILES` : fichier texte (un chemin par ligne, relatif à la
 *    racine du repo). Remplacement manuel de git — rejouer un tir CI chez
 *    soi, ou un scénario donné ;
 *  — GitHub Actions (`GITHUB_ACTIONS=true`) : PR → ancêtre commun avec la
 *    branche de base ; poussée sur main → `before` de l'événement. Le clone
 *    doit porter l'historique (fetch-depth: 0) : un `before` introuvable,
 *    une poussée forcée, un événement sans base (workflow_dispatch, schedule)
 *    → suite entière, jamais une liste vide qui passerait pour « rien changé » ;
 *  — sinon, en local : ancêtre commun avec `E2E_BASE` (défaut origin/main,
 *    repli main) → ARBRE DE TRAVAIL (commits de la branche + modifs non
 *    commitées + fichiers non suivis).
 *
 * Tous les chemins sont relatifs à la racine du repo, séparés par NUL côté
 * git (un nom de fichier avec espace ou accent n'est jamais coupé).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export type ChangeSet =
  | {
      all: false;
      files: string[];
      source: string;
      /** Révision portant l'ANCIEN contenu (ancêtre commun, « before ») : les locales s'y comparent. */
      base: string | null;
    }
  | { all: true; why: string };

const ZERO_SHA = /^0+$/;

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

const splitNul = (out: string): string[] => out.split('\0').filter(Boolean);

/** Racine du repo (worktree compris) depuis un dossier de travail. */
export function repoRoot(cwd: string = process.cwd()): string | null {
  try {
    return git(cwd, ['rev-parse', '--show-toplevel']).trim();
  } catch {
    return null;
  }
}

function tryGit(root: string, args: string[]): string | null {
  try {
    return git(root, args);
  } catch {
    return null;
  }
}

/** `base…HEAD` committé uniquement (checkout propre : pas d'arbre de travail). */
function committedChanges(root: string, base: string, source: string): ChangeSet | null {
  const mergeBase = tryGit(root, ['merge-base', base, 'HEAD']);
  if (mergeBase === null) return null;
  const out = tryGit(root, ['diff', '--name-only', '-z', mergeBase.trim(), 'HEAD']);
  if (out === null) return null;
  return { all: false, files: splitNul(out), source, base: mergeBase.trim() };
}

export function localChanges(root: string, env: NodeJS.ProcessEnv): ChangeSet {
  const wanted = env.E2E_BASE?.trim();
  const candidates = wanted ? [wanted] : ['origin/main', 'main'];
  for (const base of candidates) {
    const mergeBase = tryGit(root, ['merge-base', base, 'HEAD']);
    if (mergeBase === null) continue;
    // Arbre de travail (index + modifs) contre l'ancêtre commun, puis les
    // fichiers non suivis — un composant tout neuf est déjà importé par
    // celui qui l'utilise : la fermeture le voit sur disque.
    const tracked = tryGit(root, ['diff', '--name-only', '-z', mergeBase.trim()]);
    const untracked = tryGit(root, ['ls-files', '--others', '--exclude-standard', '-z']);
    if (tracked === null || untracked === null) break;
    return {
      all: false,
      files: [...new Set([...splitNul(tracked), ...splitNul(untracked)])],
      source: `${base} (ancêtre commun ${mergeBase.trim().slice(0, 7)}) → arbre de travail`,
      base: mergeBase.trim(),
    };
  }
  const named = wanted ?? 'origin/main ni main';
  return { all: true, why: `base de comparaison introuvable (${named})` };
}

interface GitHubEvent {
  before?: string;
  pull_request?: { base?: { sha?: string } };
}

function githubChanges(root: string, env: NodeJS.ProcessEnv): ChangeSet {
  let event: GitHubEvent = {};
  try {
    if (env.GITHUB_EVENT_PATH) {
      event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) as GitHubEvent;
    }
  } catch {
    // Payload illisible : on ne connaît que le nom de l'événement.
  }

  const eventNames: Record<string, 'pull_request' | 'push' | 'other'> = {
    pull_request: 'pull_request',
    pull_request_target: 'pull_request',
    merge_group: 'pull_request',
    push: 'push',
  };
  const kind = eventNames[env.GITHUB_EVENT_NAME ?? ''] ?? 'other';

  if (kind === 'pull_request') {
    const baseRef = env.GITHUB_BASE_REF ? `origin/${env.GITHUB_BASE_REF}` : null;
    const fromRef = baseRef
      ? committedChanges(root, baseRef, `PR → ancêtre commun avec ${baseRef}`)
      : null;
    if (fromRef) return fromRef;
    // Clone sans la branche de base : le SHA de base du payload est un ancêtre
    // du commit de fusion (checkout de refs/pull/N/merge).
    const baseSha = event.pull_request?.base?.sha;
    const fromSha = baseSha
      ? committedChanges(root, baseSha, `PR → base ${baseSha.slice(0, 7)}`)
      : null;
    return fromSha ?? { all: true, why: 'base de la PR introuvable dans le clone' };
  }

  if (kind === 'push') {
    const before = event.before;
    if (!before || ZERO_SHA.test(before)) {
      return { all: true, why: 'création de branche — pas de « before » à comparer' };
    }
    // Poussée forcée ou historique réécrit : `before` n'est plus un ancêtre ;
    // un diff bidon vaudrait mieux qu'aucun — on ne joue pas avec : tout tourne.
    const ancestor = tryGit(root, ['merge-base', '--is-ancestor', before, 'HEAD']);
    if (ancestor === null) {
      return { all: true, why: `« before » ${before.slice(0, 7)} hors du clone ou hors ancêtres` };
    }
    const out = tryGit(root, ['diff', '--name-only', '-z', before, 'HEAD']);
    // `out === ''` = rien changé entre les deux (poussée de métadonnées) :
    // liste VIDE, à ne pas confondre avec un échec (`null`).
    if (out === null) {
      return { all: true, why: `diff introuvable pour la poussée (${before.slice(0, 7)})` };
    }
    return {
      all: false,
      files: splitNul(out),
      source: `poussée ${before.slice(0, 7)} → HEAD`,
      base: before,
    };
  }

  return {
    all: true,
    why: `événement « ${env.GITHUB_EVENT_NAME ?? '?'} » : pas de base de comparaison`,
  };
}

/** La liste des fichiers changés — ou la décision de tout jouer. */
export function changedFiles(root: string, env: NodeJS.ProcessEnv): ChangeSet {
  const listPath = env.E2E_CHANGED_FILES?.trim();
  if (listPath) {
    const files = readFileSync(listPath, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    // `E2E_CHANGED_BASE` : révision de l'ancien contenu, pour qu'une locale
    // de la liste se développe en clés (rejeu d'un tir CI chez soi).
    return {
      all: false,
      files,
      source: `E2E_CHANGED_FILES (${listPath})`,
      base: env.E2E_CHANGED_BASE?.trim() || null,
    };
  }
  if (env.GITHUB_ACTIONS === 'true') return githubChanges(root, env);
  return localChanges(root, env);
}
