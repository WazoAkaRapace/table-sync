/**
 * LE VERDICT DE L'ÉCRAN DE TABLE — la décision, pure.
 *
 * Quand le combat que l'écran MONTRAIT se termine, la table lit son issue
 * avant que la couverture ne se repose. Ce que le serveur en dit arrive par
 * deux chemins — la liste des rencontres (`?view=table`) et le détail — et
 * l'un ou l'autre confirme la fin le premier : l'écran lit le premier venu.
 *
 * `ended_at` fait la part des choses entre « vient de se terminer » et un
 * combat refermé pendant que la tablette dormait ou montrait autre chose :
 * seules les premières minutes qui suivent la clôture se prononcent. Une
 * issue nulle ne prononce pas de mot — l'écran referme alors le combat sans
 * verdict (le pont). Une clôture ancienne referme comme avant.
 */

import type { CombatOutcome, EncounterDetail, EncounterSummary } from '@table-sync/shared';
import { parseSqliteDate } from '../../../dates';

/** Ce qu'un combat terminé dit à l'écran : la liste ou le détail, l'un comme l'autre. */
export type VerdictSource = Pick<
  EncounterSummary,
  'id' | 'name' | 'round' | 'status' | 'outcome' | 'endedAt'
>;

/** Le verdict que l'écran prononce. */
export interface TableVerdict {
  /**
   * La clôture ET son issue : une correction de l'issue, une seconde clôture
   * du même combat, font chacun un autre verdict — le même ne se prononce
   * jamais deux fois.
   */
  key: string;
  encounterId: number;
  /** L'issue choisie par le MD — null : le combat se referme sans verdict (le pont). */
  outcome: CombatOutcome | null;
}

/**
 * Ce que le serveur dit d'un combat terminé, et QUAND l'écran l'a appris :
 * l'horodatage de la réponse. L'horloge n'est pas lue pendant le rendu —
 * l'heure où la nouvelle est arrivée vaut mieux qu'un « maintenant ».
 */
export interface VerdictNews {
  source: VerdictSource;
  at: number;
}

/**
 * Combien de temps une clôture se prononce encore. Large : un événement manqué
 * (socket à demi mort) est rattrapé par la sonde de 30 s — le verdict arrive
 * en retard, mais il est vrai. Une tablette qui se réveille une demi-heure
 * plus tard ne rejoue rien.
 */
export const VERDICT_FRESH_MS = 90_000;

/**
 * L'heure du serveur peut devancer celle de la tablette : une clôture dite
 * « dans le futur » se prononce quand même, dans cette marge.
 */
const CLOCK_AHEAD_MS = 90_000;

/**
 * Le verdict que l'écran prononce, ou rien.
 *
 * - `displayed` : le combat que l'écran montre (il était actif il y a un
 *   instant) — un combat terminé que l'écran n'a jamais montré ne se prononce
 *   pas ;
 * - `news` : ce que le serveur en dit (liste ou détail), et quand la réponse
 *   est arrivée.
 */
export function tableVerdict(
  displayed: number | null,
  news: VerdictNews | null,
): TableVerdict | null {
  if (displayed === null || !news || news.source.id !== displayed) return null;
  const { source, at } = news;
  if (source.status !== 'ended') return null;
  // Une clôture sans date (combats terminés avant l'issue du combat) est
  // ancienne par construction : elle ne se prononce pas.
  if (source.endedAt === null) return null;
  const age = at - parseSqliteDate(source.endedAt).getTime();
  if (!Number.isFinite(age) || age > VERDICT_FRESH_MS || age < -CLOCK_AHEAD_MS) return null;
  return {
    key: `${source.id}:${source.endedAt}:${source.outcome ?? 'none'}`,
    encounterId: source.id,
    outcome: source.outcome,
  };
}

/**
 * Parmi les deux chemins — la liste des rencontres et le détail —, celui qui
 * dit le combat terminé (la liste d'abord), avec l'heure où sa réponse est
 * arrivée.
 */
export function endedSource(
  encounterId: number,
  list: EncounterSummary[] | undefined,
  listAt: number,
  detail: EncounterDetail | null | undefined,
  detailAt: number,
): VerdictNews | null {
  const listed = list?.find((e) => e.id === encounterId);
  if (listed?.status === 'ended') return { source: listed, at: listAt };
  if (detail?.id === encounterId && detail.status === 'ended')
    return { source: detail, at: detailAt };
  return null;
}
