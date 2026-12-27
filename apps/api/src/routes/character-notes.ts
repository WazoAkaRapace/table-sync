/**
 * Character notes routes: free-form notes with simple formatting.
 * Same ownership pattern as character-features.
 */

import type {
  CharacterNote,
  CreateCharacterNotePayload,
  PatchCharacterNotePayload,
  ReorderPayload,
} from '@table-sync/shared';
import { eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { getDb } from '../db/index.ts';
import { cols } from '../db/projections.ts';
import { characterNotes, characters } from '../db/schema.ts';
import { bus } from '../sync/bus.ts';
import { checkCharacterAccess } from './lib/access.ts';
import { isPartyGM, isPartyMember, requireUser } from './lib/membership.ts';
import { apiMsg } from './messages.ts';

function mapNote(row: any): CharacterNote {
  return {
    id: row.id,
    characterId: row.character_id,
    title: row.title,
    content: row.content,
    sortOrder: row.sort_order,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
  };
}

function getNoteWithCharacter(noteId: number): { note: any; char: any } | null {
  const drizzle = getDrizzle();
  const note = drizzle
    .select(cols(characterNotes))
    .from(characterNotes)
    .where(eq(characterNotes.id, noteId))
    .get() as any;
  if (!note) return null;
  const char = drizzle
    .select(cols(characters))
    .from(characters)
    .where(eq(characters.id, note.character_id))
    .get() as any;
  if (!char) return null;
  return { note, char };
}

function getCharacter(drizzle: ReturnType<typeof getDrizzle>, id: number): any {
  return drizzle
    .select(cols(characters))
    .from(characters)
    .where(eq(characters.id, id))
    .get() as any;
}

function isOwnerOrGM(char: any, userId: number): boolean {
  return char.owner_id === userId || isPartyGM(char.party_id, userId);
}

/** Garde « éditeur de notes » : membre du groupe, puis owner/MD (les libellés
 *  403 sont propres à ce fichier). Renvoie false après réponse envoyée. */
function guardNoteEditor(
  req: FastifyRequest,
  reply: FastifyReply,
  char: any,
  userId: number,
): boolean {
  if (!isPartyMember(char.party_id, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'Not a party member') });
    return false;
  }
  if (!isOwnerOrGM(char, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'Only the owner or GM can modify') });
    return false;
  }
  return true;
}

/** Préambule partagé des routes « /characters/:id/notes* » : requireUser +
 *  personnage + régime d'accès — lecture (membre du groupe, cachée = 404)
 *  ou écriture (garde éditeur). Les libellés 403/404 restent ceux de ce
 *  fichier. Renvoie null après réponse envoyée — l'appelant fait `return`. */
function noteCharCtx(
  req: FastifyRequest,
  reply: FastifyReply,
  mode: 'read' | 'edit',
): { userId: number; charId: number; drizzle: ReturnType<typeof getDrizzle>; char: any } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const charId = Number((req.params as any).id);
  const drizzle = getDrizzle();
  const char = getCharacter(drizzle, charId);
  if (!char) {
    reply.code(404).send({ error: apiMsg(req, 'Character not found') });
    return null;
  }
  if (mode === 'read') {
    // Membre + fiche visible — garde commune lib/access.ts (libellés « Not a
    // party member » / « Character not found », épinglés par les tests).
    if (
      !checkCharacterAccess(req, reply, char, userId, {
        access: 'member-visible',
        notMemberMsg: 'Not a party member',
        notFoundMsg: 'Character not found',
      })
    ) {
      return null;
    }
  } else if (!guardNoteEditor(req, reply, char, userId)) {
    return null;
  }
  return { userId, charId, drizzle, char };
}

/** Porte « note par id » (PATCH/DELETE /character-notes/:noteId) : 404 « Note
 *  not found », puis la garde éditeur sur la fiche porteuse. Renvoie null
 *  après avoir envoyé la réponse — l'appelant fait `return`. */
function getNoteForEditor(
  req: FastifyRequest,
  reply: FastifyReply,
  noteId: number,
  userId: number,
): { note: any; char: any } | null {
  const pair = getNoteWithCharacter(noteId);
  if (!pair) {
    reply.code(404).send({ error: apiMsg(req, 'Note not found') });
    return null;
  }
  if (!guardNoteEditor(req, reply, pair.char, userId)) return null;
  return pair;
}

export async function characterNoteRoutes(app: FastifyInstance) {
  app.get('/characters/:id/notes', async (req, reply) => {
    const ctx = noteCharCtx(req, reply, 'read');
    if (!ctx) return;
    const { charId, drizzle } = ctx;

    const rows = drizzle
      .select(cols(characterNotes))
      .from(characterNotes)
      .where(eq(characterNotes.characterId, charId))
      .orderBy(characterNotes.sortOrder, characterNotes.createdAt)
      .all();
    return { notes: rows.map(mapNote) };
  });

  app.post('/characters/:id/notes', async (req, reply) => {
    const ctx = noteCharCtx(req, reply, 'edit');
    if (!ctx) return;
    const { userId, charId, drizzle, char } = ctx;

    const body = req.body as CreateCharacterNotePayload;
    const title = body?.title?.trim();
    if (!title) return reply.code(400).send({ error: apiMsg(req, 'Title is required') });

    const nextSort = (
      drizzle
        .select({
          next: sql<number>`coalesce(max(${characterNotes.sortOrder}), -1) + 1`,
        })
        .from(characterNotes)
        .where(eq(characterNotes.characterId, charId))
        .get() as any
    ).next;

    const row = drizzle
      .insert(characterNotes)
      .values({
        characterId: charId,
        title,
        content: body.content?.trim() || null,
        sortOrder: nextSort,
      })
      .returning(cols(characterNotes))
      .get();
    const note = mapNote(row);
    bus.emitChange({
      type: 'character:change',
      partyId: char.party_id,
      characterId: charId,
      action: 'sheet',
      actorUserId: userId,
    });
    return reply.code(201).send({ note });
  });

  /** Préambule « note par id » éditeur (PATCH/DELETE) : requireUser + la note
   *  + la garde éditeur. Renvoie null après réponse envoyée — l'appelant fait
   *  `return`. */
  function noteEditorCtx(
    req: FastifyRequest,
    reply: FastifyReply,
  ): { userId: number; noteId: number; note: any; char: any } | null {
    const userId = requireUser(req, reply);
    if (userId === null) return null;
    const noteId = Number((req.params as any).noteId);
    const pair = getNoteForEditor(req, reply, noteId, userId);
    if (pair === null) return null;
    const { note, char } = pair;
    return { userId, noteId, note, char };
  }

  app.patch('/character-notes/:noteId', async (req, reply) => {
    const ctx = noteEditorCtx(req, reply);
    if (ctx === null) return;
    const { userId, noteId, note, char } = ctx;

    const body = req.body as PatchCharacterNotePayload;
    const values: Record<string, unknown> = {};
    if (body.title !== undefined) values.title = body.title.trim();
    if (body.content !== undefined) values.content = body.content;
    if (Object.keys(values).length === 0) {
      return reply.code(400).send({ error: apiMsg(req, 'No fields to update') });
    }
    values.updatedAt = sql`datetime('now')`;

    const drizzle = getDrizzle();
    drizzle.update(characterNotes).set(values).where(eq(characterNotes.id, noteId)).run();
    const updated = mapNote(
      drizzle
        .select(cols(characterNotes))
        .from(characterNotes)
        .where(eq(characterNotes.id, noteId))
        .get(),
    );
    bus.emitChange({
      type: 'character:change',
      partyId: char.party_id,
      characterId: note.character_id,
      action: 'sheet',
      actorUserId: userId,
    });
    return { note: updated };
  });

  // ---------- Reorder the whole note list ----------
  // The client sends the full id list after a drop; the server rewrites
  // sort_order = index in one transaction. updatedAt stays untouched — moving
  // a card is not editing its content.
  app.patch('/characters/:id/notes/order', async (req, reply) => {
    const ctx = noteCharCtx(req, reply, 'edit');
    if (!ctx) return;
    const { userId, charId, drizzle, char } = ctx;

    const body = req.body as ReorderPayload;
    const order = [
      ...new Set(
        (Array.isArray(body?.order) ? body.order : []).map(Number).filter(Number.isInteger),
      ),
    ];
    if (order.length === 0)
      return reply.code(400).send({ error: apiMsg(req, 'Order is required') });

    // Every id must belong to this character — a foreign id would silently
    // rewrite another sheet's ordering
    const owned = new Set(
      (
        drizzle
          .select({ id: characterNotes.id })
          .from(characterNotes)
          .where(inArray(characterNotes.id, order))
          .all() as any[]
      ).map((r) => r.id),
    );
    if (order.some((id) => !owned.has(id))) {
      return reply.code(400).send({ error: apiMsg(req, 'Note does not belong to this character') });
    }

    getDb().transaction(() => {
      order.forEach((id, index) => {
        drizzle
          .update(characterNotes)
          .set({ sortOrder: index })
          .where(eq(characterNotes.id, id))
          .run();
      });
    })();

    bus.emitChange({
      type: 'character:change',
      partyId: char.party_id,
      characterId: charId,
      action: 'sheet',
      actorUserId: userId,
    });
    return { ok: true };
  });

  app.delete('/character-notes/:noteId', async (req, reply) => {
    const ctx = noteEditorCtx(req, reply);
    if (ctx === null) return;
    const { userId, noteId, note, char } = ctx;

    getDrizzle().delete(characterNotes).where(eq(characterNotes.id, noteId)).run();
    bus.emitChange({
      type: 'character:change',
      partyId: char.party_id,
      characterId: note.character_id,
      action: 'sheet',
      actorUserId: userId,
    });
    return reply.code(204).send();
  });
}
