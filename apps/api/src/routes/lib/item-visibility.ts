/**
 * Visibilité des objets — la règle commune de GET /items/:id et de la
 * lecture d'illustration : fetch + 404 « item not found », puis custom →
 * membres du groupe propriétaire uniquement (les objets SRD, party_id NULL,
 * sont publics).
 */

import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import { items } from '../../db/schema.ts';
import { apiMsg } from '../messages.ts';
import { isPartyMember } from './membership.ts';

/** L'objet visible par l'appelant : fetch + 404 « item not found » + la règle
 *  de visibilité partagée. Renvoie null après réponse envoyée — l'appelant
 *  fait `return`. */
export function itemVisibleCtx(
  req: FastifyRequest,
  reply: FastifyReply,
  itemId: number,
  userId: number,
): any | null {
  const row = getDrizzle().select(cols(items)).from(items).where(eq(items.id, itemId)).get() as any;
  if (!row) {
    reply.code(404).send({ error: apiMsg(req, 'item not found') });
    return null;
  }
  // Custom items are only visible to members of the owning party (SRD items have party_id NULL).
  if (row.party_id != null && !isPartyMember(row.party_id, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'not a member') });
    return null;
  }
  return row;
}
