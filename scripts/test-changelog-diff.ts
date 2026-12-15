/**
 * Sanity checks du popup de diff (changelog.ts) : diffEntriesFrom couvre la
 * matrice réelle des builds — release calver, build main sha-<commit>, zone
 * en attente (version:null) annoncée dès le build main, sans attendre le
 * tag. Le bug d'origine : un build sha d'un commit non released ne trouvait
 * AUCUNE entrée → popup jamais montré, même avec des nouveautés merger.
 * Run: npx tsx scripts/test-changelog-diff.ts
 */
import type { ChangelogEntry } from '../apps/web/src/changelog.ts';

// Le module embarque __CHANGELOG__ (injecté par vite au build) : on pose le
// journal de test AVANT l'import dynamique — l'identifiant résout via le
// global, sinon ReferenceError à l'évaluation du module.
const e = (version: string | null, sha: string | null, title: string): ChangelogEntry => ({
  version,
  sha,
  date: '2026-12-15',
  title,
  items: [],
});

/** Journal COURANT : deux merges non released au-dessus du lot 2026.12.15. */
const JOURNAL: ChangelogEntry[] = [
  e(null, null, 'verrou'),
  e(null, null, 'carillon'),
  e('2026.12.15-4', '2b75aecb', 'écran de table au tour suivant'),
  e('2026.12.15-3', '2b75aecb', 'robustesse du traqueur'),
  e('2026.12.14-2', 'aaa11111', 'lot de la veille'),
];
/** Le MÊME journal une fois le lot versionné (release-tag : sommet calver). */
const JOURNAL_RELEASE: ChangelogEntry[] = [
  e('2026.12.16-2', '740d0118', 'verrou'),
  e('2026.12.16-1', '740d0118', 'carillon'),
  e('2026.12.15-4', '2b75aecb', 'écran de table au tour suivant'),
  e('2026.12.15-3', '2b75aecb', 'robustesse du traqueur'),
  e('2026.12.14-2', 'aaa11111', 'lot de la veille'),
];

(globalThis as unknown as { __CHANGELOG__: ChangelogEntry[] }).__CHANGELOG__ = JOURNAL;

const SHA_RELEASE = 'sha-2b75aecbff868fb3a1c2d3e4f5a6b7c8d9e0f1a2'; // build CI du commit released
const SHA_MERGE = 'sha-740d0118aa9b15c991a05092bb6ec7cfe7279c9b'; // build CI d'un merge NON released
const SHA_SUIVANT = 'sha-abc123def4567890aa9b15c991a05092bb6ec7cf'; // un merge ENCORE plus récent

let failures = 0;
function check(
  diff: (entries: ChangelogEntry[], seen: string | null, current: string) => ChangelogEntry[],
  label: string,
  seen: string | null,
  current: string,
  expected: string[],
  journal: ChangelogEntry[] = JOURNAL,
): void {
  const got = diff(journal, seen, current).map((x) => x.title);
  const ok = JSON.stringify(got) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.error(`✗ ${label}: got ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

// Import dynamique APRÈS le pose du global (un import statique s'évaluerait
// avant, et le global n'existe pas sous tsx).
void (async () => {
  const { diffEntriesFrom } = await import('../apps/web/src/changelog.ts');

  // ---------- Le bug d'origine : refresh sur un build main non released ----------
  check(
    diffEntriesFrom,
    "stamp release → build sha d'un merge récent : la zone en attente remonte",
    '2026.12.15-4',
    SHA_MERGE,
    ['verrou', 'carillon'],
  );
  check(
    diffEntriesFrom,
    'stamp vieux lot → build sha récent : tout ce qui est au-dessus du stamp',
    '2026.12.14-2',
    SHA_MERGE,
    ['verrou', 'carillon', 'écran de table au tour suivant', 'robustesse du traqueur'],
  );

  // ---------- Refresh du MÊME build : jamais deux fois ----------
  check(diffEntriesFrom, 'refresh du même build sha : rien', SHA_MERGE, SHA_MERGE, []);
  check(diffEntriesFrom, 'refresh du même build calver : rien', '2026.12.15-4', '2026.12.15-4', []);

  // ---------- Nouveau merge pendant qu'on suit les builds main ----------
  check(
    diffEntriesFrom,
    'stamp sha jamais released → merge suivant : la zone en attente (re)remonte',
    SHA_MERGE,
    SHA_SUIVANT,
    ['verrou', 'carillon'],
  );

  // ---------- Release après avoir suivi les builds main : pas de doublon ----------
  check(
    diffEntriesFrom,
    'stamp sha du commit released → build release même commit : rien',
    SHA_MERGE,
    '2026.12.16-2',
    [],
    JOURNAL_RELEASE,
  );
  check(
    diffEntriesFrom,
    'stamp sha du commit released → build sha du même commit : rien',
    SHA_MERGE,
    'sha-740d0118aa9b15c991a05092bb6ec7cfe7279c9b',
    [],
    JOURNAL_RELEASE,
  );

  // ---------- Release après un stamp calver : le diff nominal ----------
  check(
    diffEntriesFrom,
    'stamp release précédent → nouvelle release : les entrées du lot',
    '2026.12.15-4',
    '2026.12.16-2',
    ['verrou', 'carillon'],
    JOURNAL_RELEASE,
  );

  // ---------- Rollback : stamp plus récent que le build servi ----------
  check(
    diffEntriesFrom,
    'stamp plus récent que le build servi (rollback) : rien',
    '2026.12.16-2',
    SHA_RELEASE,
    [],
    JOURNAL_RELEASE,
  );

  // ---------- Stamps inconnus ----------
  // Calver inconnu : tout ce que le build embarque depuis son entrée (le
  // lot du stamp dans un vrai build release, dont l'embarqué est borné au
  // lot — voir vite.config.ts).
  check(
    diffEntriesFrom,
    'stamp calver inconnu → build calver : tout le journal embarqué depuis le sommet du build',
    '2026.11.01-1',
    '2026.12.15-4',
    ['écran de table au tour suivant', 'robustesse du traqueur', 'lot de la veille'],
  );
  check(
    diffEntriesFrom,
    'stamp calver inconnu → build sha : la zone en attente',
    '2026.11.01-1',
    SHA_MERGE,
    ['verrou', 'carillon'],
  );

  // ---------- Embarqué d'un vrai build release (lot seul, vite.config) ----------
  // L'embarqué d'un build calver est borné au lot stampé : un stamp inconnu
  // doit remonter TOUT le lot, pas l'entrée du build seule (vécu
  // 2026-12-15 : le lot -5..-9 invisible, popup réduit à « issue du combat »).
  const EMBEDDED_LOT: ChangelogEntry[] = [
    e('2026.12.16-2', '740d0118', 'verrou'),
    e('2026.12.16-1', '740d0118', 'carillon'),
    e('2026.12.15-4', '2b75aecb', 'écran de table au tour suivant'),
  ];
  check(
    diffEntriesFrom,
    'embarqué lot seul, stamp inconnu : tout le lot remonte',
    '2026.11.01-1',
    '2026.12.16-2',
    ['verrou', 'carillon', 'écran de table au tour suivant'],
    EMBEDDED_LOT,
  );
  check(
    diffEntriesFrom,
    'embarqué lot seul, stamp du lot précédent : tout le lot remonte',
    '2026.12.14-2',
    '2026.12.16-2',
    ['verrou', 'carillon', 'écran de table au tour suivant'],
    EMBEDDED_LOT,
  );
  check(
    diffEntriesFrom,
    'embarqué lot seul, stamp du build courant : rien',
    '2026.12.16-2',
    '2026.12.16-2',
    [],
    EMBEDDED_LOT,
  );

  // ---------- Builds sans entrée ni zone en attente ----------
  check(
    diffEntriesFrom,
    'build calver sans entrée dans le journal : rien',
    '2026.12.15-4',
    '2026.12.20',
    [],
  );
  check(
    diffEntriesFrom,
    'build sha, journal sans pendante (docs-only merge) : rien',
    '2026.12.16-2',
    SHA_SUIVANT,
    [],
    JOURNAL_RELEASE,
  );

  // ---------- dev : jamais ----------
  check(diffEntriesFrom, 'build dev : rien', '2026.12.15-4', 'dev', []);
  check(diffEntriesFrom, 'stamp dev : rien', 'dev', '2026.12.15-4', []);
  check(diffEntriesFrom, 'première visite (stamp null) : rien', null, '2026.12.15-4', []);

  if (failures > 0) {
    console.error(`\n${failures} échec(s).`);
    process.exitCode = 1;
  } else {
    console.log('\nALL GREEN');
  }
})();
