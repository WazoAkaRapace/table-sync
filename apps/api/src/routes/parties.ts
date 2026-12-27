/**
 * Party routes: create, list, detail, join, update.
 */

import type {
  CreatePartyPayload,
  EncumbranceMode,
  JoinPartyPayload,
  PartyRole,
} from '@table-sync/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { getDb } from '../db/index.ts';
import { cols } from '../db/projections.ts';
import { characters, parties, partyBans, partyMembers, users } from '../db/schema.ts';
import { bus } from '../sync/bus.ts';
import { attachCharacterClasses } from './lib/character-classes.ts';
import { mapCharacterSummary } from './lib/mappers.ts';
import { generateInviteCode, isPartyGM, isPartyMember, requireUser } from './lib/membership.ts';
import { sendCachedJson } from './httpCache.ts';
import { apiMsg } from './messages.ts';
import {
  BanMemberBody,
  CreatePartyBody,
  JoinPartyBody,
  NoBody,
  UpdatePartyBody,
} from '../validation.ts';

/** Ligne `parties` → vue API (contrat Party de @table-sync/shared). */
function partyView(row: any) {
  return {
    id: row.id,
    name: row.name,
    gmUserId: row.gm_user_id,
    inviteCode: row.invite_code,
    encumbranceMode: row.encumbrance_mode,
    playersCreateItems: !!row.players_create_items,
    createdAt: row.created_at,
  };
}

/**
 * Préambule commun des routes d'administration d'un groupe : authentifie
 * puis exige le rôle MD. Réponse déjà envoyée (401/403) → null.
 */
function requirePartyGM(partyId: number, req: FastifyRequest, reply: FastifyReply): number | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  if (!isPartyGM(partyId, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'GM only') });
    return null;
  }
  return userId;
}

/** La ligne parties du ctx de route — 404 « party not found » sinon.
 *  Renvoie null après réponse envoyée — l'appelant fait `return`. */
function getPartyOr404(req: FastifyRequest, reply: FastifyReply, partyId: number): any {
  const party = getDrizzle()
    .select(cols(parties))
    .from(parties)
    .where(eq(parties.id, partyId))
    .get() as any;
  if (!party) reply.code(404).send({ error: apiMsg(req, 'party not found') });
  return party;
}

/** Préambule des routes GM « :id/members/:userId » et « :id/bans/:userId » :
 *  les deux ids de chemin + le garde GM. Renvoie null après réponse envoyée. */
function gmTargetCtx(
  req: FastifyRequest<{ Params: { id: string; userId: string } }>,
  reply: FastifyReply,
): {
  partyId: number;
  targetId: number;
  userId: number;
  drizzle: ReturnType<typeof getDrizzle>;
} | null {
  const partyId = Number(req.params.id);
  const targetId = Number(req.params.userId);
  const userId = requirePartyGM(partyId, req, reply);
  if (userId === null) return null;
  return { partyId, targetId, userId, drizzle: getDrizzle() };
}

export async function partyRoutes(app: FastifyInstance) {
  // ---------- List my parties ----------
  app.get('/parties', async (req: FastifyRequest, reply: FastifyReply) => {
    const userId = requireUser(req, reply);
    if (userId === null) return;
    const drizzle = getDrizzle();
    const rows = drizzle
      .select({
        ...cols(parties),
        role: partyMembers.role,
        gm_name: users.displayName,
        // Table-qualified outer reference by hand: drizzle renders
        // ${parties.id} as bare "id" in select fields — it resolves outward
        // only because party_members has no id column. Don't rely on that.
        member_count: sql<number>`(SELECT COUNT(*) FROM party_members x WHERE x.party_id = parties.id)`,
      })
      .from(parties)
      .innerJoin(
        partyMembers,
        and(eq(partyMembers.partyId, parties.id), eq(partyMembers.userId, userId)),
      )
      .leftJoin(users, eq(users.id, parties.gmUserId))
      // The register pins the LAST OPENED party first (per member —
      // party_members.last_opened_at). Never-opened parties fall back to
      // creation order. Hand-qualified: users is joined and a bare
      // "created_at" would be ambiguous.
      .orderBy(
        sql`COALESCE(party_members.last_opened_at, parties.created_at) DESC`,
        desc(parties.createdAt),
        desc(parties.id),
      )
      .all();
    // Roster names for the register's current entry — parties are few, one batched query.
    // The register writes ACTIVE characters only: hidden (secret prep) sheets
    // stay out of the names AND the count for everyone — the party page and
    // the GM dashboard carry them, with their « Caché » marker.
    const partyIds: number[] = rows.map((r: any) => r.id);
    const rosterByParty = new Map<number, string[]>();
    if (partyIds.length > 0) {
      const nameRows = drizzle
        .select({
          party_id: characters.partyId,
          name: characters.name,
          hidden: characters.hidden,
        })
        .from(characters)
        .where(inArray(characters.partyId, partyIds))
        .orderBy(sql`${characters.name} COLLATE NOCASE ASC`)
        .all() as any[];
      for (const nr of nameRows) {
        if (nr.hidden) continue;
        const list = rosterByParty.get(nr.party_id) ?? [];
        list.push(nr.name);
        rosterByParty.set(nr.party_id, list);
      }
    }
    return reply.send({
      parties: rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        gmUserId: r.gm_user_id,
        gmName: r.gm_name,
        inviteCode: r.invite_code,
        encumbranceMode: r.encumbrance_mode,
        playersCreateItems: !!r.players_create_items,
        role: r.role,
        createdAt: r.created_at,
        memberCount: r.member_count,
        characterCount: rosterByParty.get(r.id)?.length ?? 0,
        characterNames: rosterByParty.get(r.id) ?? [],
      })),
    });
  });

  // ---------- Create party (creator becomes GM) ----------
  app.post(
    '/parties',
    { schema: { body: CreatePartyBody } },
    async (req: FastifyRequest<{ Body: CreatePartyPayload }>, reply: FastifyReply) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const { name, encumbranceMode } = req.body || { name: '', encumbranceMode: 'variant' };
      if (!name?.trim()) return reply.code(400).send({ error: apiMsg(req, 'name is required') });
      const mode = (
        ['variant', 'standard', 'slots'].includes(encumbranceMode) ? encumbranceMode : 'variant'
      ) as EncumbranceMode;

      const drizzle = getDrizzle();
      const code = generateInviteCode();
      const partyId = getDb().transaction(() => {
        const { id } = drizzle
          .insert(parties)
          .values({ name: name.trim(), gmUserId: userId, inviteCode: code, encumbranceMode: mode })
          .returning({ id: parties.id })
          .get();
        drizzle.insert(partyMembers).values({ partyId: id, userId, role: 'gm' }).run();
        return id;
      })();
      const row = drizzle
        .select(cols(parties))
        .from(parties)
        .where(eq(parties.id, partyId))
        .get() as any;
      return reply.code(201).send({ party: partyView(row) });
    },
  );

  // ---------- Party detail ----------
  app.get(
    '/parties/:id',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = requirePartyMember(req, reply);
      if (ctx === null) return;
      const { userId, partyId } = ctx;

      const party = getPartyOr404(req, reply, partyId);
      if (!party) return;
      const drizzle = getDrizzle();

      const members = drizzle
        .select({
          ...cols(partyMembers),
          username: users.username,
          display_name: users.displayName,
        })
        .from(partyMembers)
        .innerJoin(users, eq(users.id, partyMembers.userId))
        .where(eq(partyMembers.partyId, partyId))
        .orderBy(desc(partyMembers.role), partyMembers.joinedAt)
        .all();
      const banned = drizzle
        .select({ ...cols(partyBans), username: users.username, display_name: users.displayName })
        .from(partyBans)
        .innerJoin(users, eq(users.id, partyBans.userId))
        .where(eq(partyBans.partyId, partyId))
        .orderBy(partyBans.bannedAt)
        .all();
      const charactersAll = drizzle
        .select({ ...cols(characters), owner_name: users.displayName })
        .from(characters)
        .innerJoin(users, eq(users.id, characters.ownerId))
        .where(eq(characters.partyId, partyId))
        .orderBy(sql`${characters.name} COLLATE NOCASE ASC`)
        .all() as any[];
      // Hidden (secret prep) characters stay out of other players' views —
      // the owner and the GM (from the members rows above) still see them.
      const callerIsGM = members.some((m: any) => m.user_id === userId && m.role === 'gm');
      const visibleCharacters = charactersAll.filter(
        (c: any) => !c.hidden || c.owner_id === userId || callerIsGM,
      );

      attachCharacterClasses(visibleCharacters);
      // ETag + 304 : le détail de groupe est le gros morceau (résumé de tous
      // les personnages) et les clients le refetchent à chaque vague
      // d'invalidation — inchangé, il ne doit repartir qu'en 304.
      return sendCachedJson(req, reply, {
        party: partyView(party),
        members: members.map((m: any) => ({
          userId: m.user_id,
          username: m.username,
          displayName: m.display_name,
          role: m.role as PartyRole,
          joinedAt: m.joined_at,
        })),
        banned: banned.map((b: any) => ({
          userId: b.user_id,
          username: b.username,
          displayName: b.display_name,
          bannedAt: b.banned_at,
        })),
        characters: visibleCharacters.map(mapCharacterSummary),
      });
    },
  );

  // ---------- Who am I in this party (sonde de rôle LÉGÈRE) ----------
  // La fiche et la boîte de réception MD n'ont besoin que de DEUX booléens —
  // leur faire télécharger GET /parties/:id entier (résumé de TOUS les
  // personnages, ~150 Ko compressés) à chaque montage d'onglet et à chaque
  // vague d'invalidation (party:change, resync de reconnexion) coûtait une
  // fortune en bande passante, surtout sur la liaison faible d'une tablette.
  app.get(
    '/parties/:id/me',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = requirePartyMember(req, reply);
      if (ctx === null) return;
      const { userId, partyId } = ctx;
      // Même ordre que le détail : la non-appartenance répond AVANT l'inconnue
      // (une partie qui n'existe pas ne doit pas se distinguer d'une privée).
      const party = getDrizzle()
        .select({ playersCreateItems: parties.playersCreateItems })
        .from(parties)
        .where(eq(parties.id, partyId))
        .get() as any;
      if (!party) return reply.code(404).send({ error: apiMsg(req, 'party not found') });
      return reply.send({
        isGM: isPartyGM(partyId, userId),
        playersCreateItems: !!party.playersCreateItems,
      });
    },
  );

  // ---------- Record a party open (member) ----------
  // Fired by the web app whenever the user enters a /party/:id route.
  // Per-member register ordering only — no WS fan-out (nobody else's
  // view changes because I opened my table).
  app.post(
    '/parties/:id/open',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = requirePartyMember(req, reply);
      if (ctx === null) return;
      const { userId, partyId } = ctx;

      const drizzle = getDrizzle();
      drizzle
        .update(partyMembers)
        .set({ lastOpenedAt: sql`datetime('now')` })
        .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, userId)))
        .run();
      return reply.send({ ok: true });
    },
  );

  // ---------- Join party via invite code ----------
  app.post(
    '/parties/join',
    { schema: { body: JoinPartyBody } },

    async (req: FastifyRequest<{ Body: JoinPartyPayload }>, reply: FastifyReply) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const { inviteCode } = req.body || {};
      if (!inviteCode)
        return reply.code(400).send({ error: apiMsg(req, 'inviteCode is required') });

      const drizzle = getDrizzle();
      const party = drizzle
        .select(cols(parties))
        .from(parties)
        .where(eq(parties.inviteCode, String(inviteCode).toUpperCase()))
        .get() as any;
      if (!party) return reply.code(404).send({ error: apiMsg(req, 'invalid invite code') });

      const banned = drizzle
        .select({ one: sql`1` })
        .from(partyBans)
        .where(and(eq(partyBans.partyId, party.id), eq(partyBans.userId, userId)))
        .get();
      if (banned) return reply.code(403).send({ error: apiMsg(req, 'banned from this party') });

      const already = drizzle
        .select({ one: sql`1` })
        .from(partyMembers)
        .where(and(eq(partyMembers.partyId, party.id), eq(partyMembers.userId, userId)))
        .get();
      if (already)
        return reply.code(409).send({ error: apiMsg(req, 'already a member'), partyId: party.id });

      // Joining counts as an open — the fresh table leads the register.
      drizzle
        .insert(partyMembers)
        .values({ partyId: party.id, userId, role: 'player', lastOpenedAt: sql`datetime('now')` })
        .run();

      bus.emitChange({
        type: 'party:change',
        partyId: party.id,
        action: 'join',
        actorUserId: userId,
      });
      return reply.code(201).send({ partyId: party.id });
    },
  );

  // ---------- Remove a member (GM only) — door stays open, invite code works ----------
  app.delete(
    '/parties/:id/members/:userId',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { id: string; userId: string } }>, reply) => {
      const ctxG = gmTargetCtx(req, reply);
      if (ctxG === null) return;
      const { partyId, targetId, userId, drizzle } = ctxG;
      const target = getPartyTarget(req, reply, drizzle, partyId, targetId, 'cannot remove the GM');
      if (target === null) return;

      drizzle
        .delete(partyMembers)
        .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, targetId)))
        .run();
      // Characters stay in the party — the sheet survives, only the seat is freed.
      bus.emitChange({
        type: 'party:change',
        partyId,
        action: 'remove',
        actorUserId: userId,
        targetUserId: targetId,
      });
      return reply.send({ ok: true });
    },
  );

  // ---------- Ban a member (GM only) — seat freed AND the invite code is locked for them ----------
  app.post(
    '/parties/:id/bans',
    { schema: { body: BanMemberBody } },
    async (req: FastifyRequest<{ Params: { id: string }; Body: { userId?: number } }>, reply) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const partyId = Number(req.params.id);
      const targetId = Number(req.body?.userId);
      if (!targetId) return reply.code(400).send({ error: apiMsg(req, 'userId is required') });
      if (!isPartyGM(partyId, userId))
        return reply.code(403).send({ error: apiMsg(req, 'GM only') });

      const drizzle = getDrizzle();
      const target = getPartyTarget(req, reply, drizzle, partyId, targetId, 'cannot ban the GM');
      if (target === null) return;

      getDb().transaction(() => {
        drizzle
          .delete(partyMembers)
          .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, targetId)))
          .run();
        drizzle
          .insert(partyBans)
          .values({ partyId, userId: targetId, bannedAt: sql`datetime('now')` })
          .onConflictDoUpdate({
            target: [partyBans.partyId, partyBans.userId],
            set: { bannedAt: sql`datetime('now')` },
          })
          .run();
      })();
      bus.emitChange({
        type: 'party:change',
        partyId,
        action: 'ban',
        actorUserId: userId,
        targetUserId: targetId,
      });
      return reply.code(201).send({ ok: true });
    },
  );

  // ---------- Unban (GM only) — the invite code works again, no auto re-seat ----------
  app.delete(
    '/parties/:id/bans/:userId',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { id: string; userId: string } }>, reply) => {
      const ctxG = gmTargetCtx(req, reply);
      if (ctxG === null) return;
      const { partyId, targetId, userId, drizzle } = ctxG;
      const info = drizzle
        .delete(partyBans)
        .where(and(eq(partyBans.partyId, partyId), eq(partyBans.userId, targetId)))
        .run();
      if (info.changes === 0) return reply.code(404).send({ error: apiMsg(req, 'not banned') });

      bus.emitChange({
        type: 'party:change',
        partyId,
        action: 'unban',
        actorUserId: userId,
        targetUserId: targetId,
      });
      return reply.send({ ok: true });
    },
  );

  // ---------- Update party (GM only) ----------
  app.patch(
    '/parties/:id',
    { schema: { body: UpdatePartyBody } },
    async (
      req: FastifyRequest<{
        Params: { id: string };
        Body: {
          name?: string;
          encumbranceMode?: EncumbranceMode;
          playersCreateItems?: boolean;
        };
      }>,
      reply: FastifyReply,
    ) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const partyId = Number(req.params.id);
      if (!isPartyGM(partyId, userId))
        return reply.code(403).send({ error: apiMsg(req, 'GM only') });

      const { name, encumbranceMode, playersCreateItems } = req.body || {};
      const drizzle = getDrizzle();
      if (name !== undefined) {
        if (!name.trim())
          return reply.code(400).send({ error: apiMsg(req, 'name cannot be empty') });
        const trimmed = name.trim();
        const current = drizzle
          .select({ name: parties.name })
          .from(parties)
          .where(eq(parties.id, partyId))
          .get() as any;
        if (current && current.name !== trimmed) {
          drizzle.update(parties).set({ name: trimmed }).where(eq(parties.id, partyId)).run();
          // Action dédiée : le registre (/parties) recharge SA liste dessus —
          // les pages de groupe/Table du MD se rattrapent sur le 'stats' final.
          bus.emitChange({ type: 'party:change', partyId, action: 'rename', actorUserId: userId });
        }
      }
      if (encumbranceMode !== undefined) {
        if (!['variant', 'standard', 'slots'].includes(encumbranceMode)) {
          return reply.code(400).send({ error: apiMsg(req, 'invalid encumbranceMode') });
        }
        drizzle.update(parties).set({ encumbranceMode }).where(eq(parties.id, partyId)).run();
      }
      if (playersCreateItems !== undefined) {
        if (typeof playersCreateItems !== 'boolean') {
          return reply
            .code(400)
            .send({ error: apiMsg(req, 'playersCreateItems must be a boolean') });
        }
        drizzle
          .update(parties)
          .set({ playersCreateItems: playersCreateItems ? 1 : 0 })
          .where(eq(parties.id, partyId))
          .run();
      }
      const row = drizzle
        .select(cols(parties))
        .from(parties)
        .where(eq(parties.id, partyId))
        .get() as any;
      bus.emitChange({ type: 'party:change', partyId, action: 'stats', actorUserId: userId });
      return reply.send({ party: partyView(row) });
    },
  );

  // ---------- Disband party (GM only) — deletes EVERYTHING ----------
  // One DELETE cascades through every party-scoped table (foreign_keys=ON):
  // members, bans, characters (+ classes/spells/features/notes/inventory/
  // locations), transactions, PNJ, encounters (+ combatants) and the party's
  // custom items. Global SRD items (party_id NULL) are untouched.
  app.delete(
    '/parties/:id',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const partyId = Number(req.params.id);

      const party = getPartyOr404(req, reply, partyId);
      if (!party) return;
      const drizzle = getDrizzle();
      if (!isPartyGM(partyId, userId))
        return reply.code(403).send({ error: apiMsg(req, 'GM only') });

      drizzle.delete(parties).where(eq(parties.id, partyId)).run();

      // 'disband' — ws.ts delivers on PRE-refresh membership (the cascade
      // already emptied party_members, so the usual member gate would skip
      // everyone) and every member's tab leaves the dead party's pages.
      bus.emitChange({
        type: 'party:change',
        partyId,
        action: 'disband',
        actorUserId: userId,
      });
      return reply.code(204).send();
    },
  );
}

/**
 * Préambule membre des routes /parties/:id : requireUser puis 403 « not a
 * member » AVANT toute lecture (une partie inconnue ne doit pas se distinguer
 * d'une privée). Renvoie null après avoir envoyé la réponse — l'appelant fait
 * `return`.
 */
function requirePartyMember(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
): { userId: number; partyId: number } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const partyId = Number(req.params.id);
  if (!isPartyMember(partyId, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'not a member') });
    return null;
  }
  return { userId, partyId };
}

/**
 * Porte « membre cible » (remove/ban) : 404 « member not found », puis le
 * rôle GM est intouchable (403 au libellé propre au geste). Renvoie null
 * après avoir envoyé la réponse.
 */
function getPartyTarget(
  req: FastifyRequest,
  reply: FastifyReply,
  drizzle: ReturnType<typeof getDrizzle>,
  partyId: number,
  targetId: number,
  gmGuardMsg: string,
): any | null {
  const target = drizzle
    .select(cols(partyMembers))
    .from(partyMembers)
    .where(and(eq(partyMembers.partyId, partyId), eq(partyMembers.userId, targetId)))
    .get() as any;
  if (!target) {
    reply.code(404).send({ error: apiMsg(req, 'member not found') });
    return null;
  }
  if (target.role === 'gm') {
    reply.code(403).send({ error: apiMsg(req, gmGuardMsg) });
    return null;
  }
  return target;
}
