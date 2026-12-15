/**
 * Journal des modifications — module client.
 *
 * Deux sources : __CHANGELOG__ (embarqué au build, entrées jusqu'à la
 * version courante) et /changelog.json (complet, no-cache, pour la
 * consultation « Journal »). Le popup de diff au chargement n'utilise QUE
 * l'embarqué : zéro fetch, fonctionne même hors ligne au premier rendu.
 *
 * Versions : le build porte soit un calver lisible (2026.10.15, release),
 * soit sha-<court> (build de validation main). L'entrée du build est celle
 * dont la version OU le sha correspond à __APP_VERSION__.
 */

export type ChangelogEntry = {
  /** Calver une fois versionné par le tag de release ; null = entrée en
   *  attente (mergée, pas encore released — annoncée sur les builds main). */
  version: string | null;
  sha: string | null;
  date: string;
  title: string;
  items: string[];
};

/** Entrées jusqu'à la version du build incluse (injecté par vite.config.ts). */
declare const __CHANGELOG__: ChangelogEntry[];
export const embeddedChangelog: ChangelogEntry[] = Array.isArray(__CHANGELOG__)
  ? __CHANGELOG__
  : [];

/** Clé localStorage : dernière version VUE (stamp posé à la fermeture du popup). */
export const SEEN_KEY = 'ts-changelog-seen';

/** Cette entrée décrit-elle ce build ? (calver exact, ou sha préfixe) */
function isBuildEntry(e: ChangelogEntry, buildVersion: string): boolean {
  if (e.version === buildVersion) return true;
  const sha = buildVersion.replace(/^sha-/, '');
  return e.sha !== null && (e.sha === sha || sha.startsWith(e.sha));
}

/**
 * Entrées nouvelles entre la dernière version vue et la version courante
 * (incluse). « vu » = version ou sha précédemment stampé. Retourne [] si
 * rien de nouveau, si dev, ou si le build n'a pas d'entrée.
 *
 * Cas du build main (sha-…) d'un commit PAS encore released : aucune entrée
 * ne lui correspond (les pendantes ont version:null, sha:null jusqu'au
 * prochain tag) — ses nouveautés sont donc la ZONE EN ATTENTE, au sommet du
 * journal. On y ancre le diff : tout ce qui est au-dessus du dernier stamp
 * est nouveau, pendantes comprises. C'est ce qui fait remonter le popup dès
 * le refresh sur un build de main, sans attendre la release.
 */
export function diffEntriesFrom(
  entries: ChangelogEntry[],
  seen: string | null,
  current: string,
): ChangelogEntry[] {
  if (!seen || seen === 'dev' || current === 'dev') return [];
  if (seen === current) return [];
  const isShaBuild = current.startsWith('sha-');
  const curIdx = entries.findIndex((e) => isBuildEntry(e, current));
  const top = curIdx === -1 ? (isShaBuild ? 0 : -1) : curIdx;
  if (top === -1) return [];
  const seenIdx = entries.findIndex((e) => isBuildEntry(e, seen));
  if (seenIdx === -1) {
    // Stamp inconnu du journal. Stamp sha jamais released (popup fermé sur
    // un build main) : la zone en attente — tout ce qu'un build sha peut
    // annoncer. Calver inconnu (stamp perdu, stamp d'un lot dont l'entrée
    // n'est plus dans l'embarqué — ex. vu un lot précédent, ou import) :
    // tout ce que le build embarque depuis son entrée — le lot complet du
    // stamp, pas une seule entrée (le lot de release porte souvent
    // plusieurs nouveautés).
    return isShaBuild ? entries.filter((e) => e.version === null) : entries.slice(top);
  }
  if (seenIdx <= top) return []; // « vu » plus récent que courant : rien
  return entries.slice(top, seenIdx);
}

/** Idem, sur le journal embarqué du build. */
export function diffEntries(seen: string | null, current: string): ChangelogEntry[] {
  return diffEntriesFrom(embeddedChangelog, seen, current);
}

/** Journal complet (fetch no-cache) — consultation « Journal ». */
export async function fetchFullChangelog(): Promise<ChangelogEntry[]> {
  const res = await fetch('/changelog.json', { cache: 'no-store' });
  if (!res.ok) return embeddedChangelog;
  const data = (await res.json()) as ChangelogEntry[];
  return Array.isArray(data) ? data : embeddedChangelog;
}
