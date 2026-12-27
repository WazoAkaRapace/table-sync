/**
 * Combatants actifs d'une fiche — la requête partagée de la mutation de
 * forme (wildshape) et des transferts d'équipement (update). UNE seule
 * définition : la même règle « combatants joueur, rencontres non terminées,
 * du plus récent au plus ancien » pour tous les appelants.
 */

import { and, desc, eq, ne } from 'drizzle-orm';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import { combatants, encounters } from '../../db/schema.ts';

/** The character's player combatants in non-ended encounters (newest first). */
export function activePlayerCombatants(characterId: number): any[] {
  return getDrizzle()
    .select(cols(combatants))
    .from(combatants)
    .innerJoin(encounters, eq(combatants.encounterId, encounters.id))
    .where(
      and(
        eq(combatants.characterId, characterId),
        eq(combatants.type, 'player'),
        ne(encounters.status, 'ended'),
      ),
    )
    .orderBy(desc(encounters.createdAt), desc(combatants.id))
    .all() as any[];
}
