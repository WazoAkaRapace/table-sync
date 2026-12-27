/**
 * Ordre de tri des PNJ — le max(sort_order)+1 partagé de la création manuelle
 * (npcs) et de l'import GMA (gma/entities). UNE seule définition du « nouvel
 * élément en bas du registre ».
 */

import { eq, sql } from 'drizzle-orm';
import type { getDrizzle } from '../../db/drizzle.ts';
import { npcs } from '../../db/schema.ts';

/** Le sort_order de départ d'un nouveau PNJ du groupe : max actuel + 1
 *  (0 quand le groupe n'a encore aucun PNJ). */
export function nextNpcSortOrder(drizzle: ReturnType<typeof getDrizzle>, partyId: number): number {
  return (
    (
      drizzle
        .select({ m: sql<number | null>`max(${npcs.sortOrder})` })
        .from(npcs)
        .where(eq(npcs.partyId, partyId))
        .get() as any
    )?.m ?? 0
  );
}
