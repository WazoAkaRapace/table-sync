/**
 * Routes rencontres (encounters) — déplacées à l'identique depuis
 * routes/combat.ts (phase 4d, déplacement pur) : liste par groupe (vue GM vs
 * joueur + ETag), création, détail avec redaction PvP (PV/CA null hors
 * propres combattants, masquage noms monstres, feeling), patch et suppression.
 * Le détail porte en plus la vue « table » (`?view=table`, MD seul) : les
 * monstres y sont rédigés comme pour un joueur, les personnages gardent leurs
 * chiffres — c'est la lecture de l'écran de table tourné vers les joueurs.
 */

import type {
  CreateEncounterPayload,
  EncounterDetail,
  PatchEncounterPayload,
} from '@table-sync/shared';
import { isCombatOutcome } from '@table-sync/shared';
import { and, desc, eq, exists, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import {
  characters as charactersTable,
  combatants as combatantsTable,
  encounters as encountersTable,
} from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';
import { CreateEncounterBody, NoBody, UpdateEncounterBody } from '../../validation.ts';
import { getUserId, isPartyGM, isPartyMember, requireUser } from '../lib/membership.ts';
import { settleTurn, sortCombatants } from '../lib/turn.ts';
import { sendCachedJson } from '../httpCache.ts';
import { apiMsg } from '../messages.ts';
import {
  buildRosters,
  getEncounter,
  getEncounterForGM,
  getEncounterForUser,
  mapCombatant,
  mapEncounter,
  mapEncounterSummary,
  notifyCombatWebhook,
  notifyTurnWebhook,
  redactCombatantForView,
} from './shared.ts';

export async function encounterRoutes(app: FastifyInstance) {
  // ===== List encounters for a party =====
  app.get(
    '/parties/:partyId/encounters',
    async (
      req: FastifyRequest<{
        Params: { partyId: string };
        Querystring: { view?: string };
      }>,
      reply: FastifyReply,
    ) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const partyId = Number(req.params.partyId);
      if (!isPartyMember(partyId, userId))
        return reply.code(403).send({ error: apiMsg(req, 'Pas membre du groupe') });

      const gm = isPartyGM(partyId, userId);
      const drizzle = getDrizzle();
      // Correlated COUNT — the outer reference must be table-qualified by
      // hand: drizzle renders ${encountersTable.id} as bare "id" in select
      // fields, which the subquery's own alias (combatants c) would capture.
      const combatantCount = sql<number>`(SELECT COUNT(*) FROM combatants c WHERE c.encounter_id = encounters.id)`;

      let rows: any[];
      // createdAt a une granularité SECONDE : deux rencontres nées dans la
      // même seconde départagent arbitrairement — id descendant en tie-break
      // (la plus récente d'abord, de façon déterministe).
      if (gm) {
        // GM sees all encounters
        rows = drizzle
          .select({ ...cols(encountersTable), combatant_count: combatantCount })
          .from(encountersTable)
          .where(eq(encountersTable.partyId, partyId))
          .orderBy(desc(encountersTable.createdAt), desc(encountersTable.id))
          .all();
      } else {
        // Players only see encounters where they have a combatant (their character is in the fight)
        rows = drizzle
          .select({ ...cols(encountersTable), combatant_count: combatantCount })
          .from(encountersTable)
          .where(
            and(
              eq(encountersTable.partyId, partyId),
              exists(
                drizzle
                  .select({ one: sql`1` })
                  .from(combatantsTable)
                  .innerJoin(charactersTable, eq(charactersTable.id, combatantsTable.characterId))
                  .where(
                    and(
                      eq(combatantsTable.encounterId, encountersTable.id),
                      eq(charactersTable.ownerId, userId),
                    ),
                  ),
              ),
            ),
          )
          .orderBy(desc(encountersTable.createdAt), desc(encountersTable.id))
          .all();
      }

      // Écran de table (?view=table, MD seulement) : la liste arrive SANS son
      // roster — la projection MD y porte le vrai nom d'un monstre masqué, et
      // l'écran tourné vers les joueurs n'y lit que l'identité, le statut et
      // le nom de la rencontre. Même règle que le détail (voir plus bas) : le
      // vrai nom ne quitte jamais le serveur vers l'écran. Pour un joueur, le
      // drapeau ne change rien (son roster est déjà rédigé).
      const tableView = gm && req.query?.view === 'table';
      const rosters = tableView
        ? null
        : buildRosters(
            rows.map((r) => r.id),
            gm,
          );
      // ETag : le CombatWidget de CHAQUE joueur sonde cette liste toutes les
      // 30 s — hors combat, le corps est stable et la sonde repart en 304.
      // Le hash couvre le corps SERVI (GM vs joueur diffèrent : masquage de
      // noms, PV redressés ; la vue table n'a pas de roster) — un 304 ne peut
      // jamais fuiter entre lecteurs.
      return sendCachedJson(req, reply, {
        encounters: rows.map((r) => mapEncounterSummary(r, rosters?.get(r.id) ?? [])),
      });
    },
  );

  // ===== Create encounter (GM only) =====
  app.post(
    '/parties/:partyId/encounters',
    { schema: { body: CreateEncounterBody } },
    async (
      req: FastifyRequest<{ Params: { partyId: string }; Body: CreateEncounterPayload }>,
      reply: FastifyReply,
    ) => {
      const userId = requireUser(req, reply);
      if (userId === null) return;
      const partyId = Number(req.params.partyId);
      if (!isPartyGM(partyId, userId))
        return reply.code(403).send({ error: apiMsg(req, 'Réservé au MD') });

      const body = req.body || ({} as CreateEncounterPayload);
      const name = (body.name || '').trim();
      if (!name) return reply.code(400).send({ error: apiMsg(req, 'Le nom est requis') });

      const drizzle = getDrizzle();
      const { id } = drizzle
        .insert(encountersTable)
        .values({ partyId, name })
        .returning({ id: encountersTable.id })
        .get();
      const row = getEncounter(drizzle, id);

      bus.emitChange({
        type: 'combat:change',
        partyId,
        encounterId: id,
        action: 'turn',
        actorUserId: userId,
      });
      return reply.code(201).send({ encounter: mapEncounter(row) });
    },
  );

  // ===== Get full encounter detail (with sorted combatants) =====
  app.get(
    '/encounters/:id',
    async (
      req: FastifyRequest<{ Params: { id: string }; Querystring: { view?: string } }>,
      reply: FastifyReply,
    ) => {
      const ctx = await getEncounterForUser(req, reply);
      if (!ctx) return;
      const { enc } = ctx;

      const userId = getUserId(req);
      const gm = isPartyGM(enc.party_id, userId!);
      // Écran de table (?view=table, MD seulement) : le MD y lit SA rencontre
      // comme la table la lit — les monstres sont rédigés (noms masqués, vie
      // → état apparent), les personnages gardent leurs chiffres. Le vrai nom
      // ne quitte jamais le serveur : l'écran tourné vers les joueurs ne peut
      // pas fuiter, quel que soit l'appareil du MD qui le rend. Pour un
      // joueur, le drapeau ne change rien (sa vue est déjà rédigée).
      const tableView = gm && req.query?.view === 'table';

      const drizzle = getDrizzle();

      // Players can only view encounters they're part of (have a combatant in)
      if (!gm) {
        const isInEncounter = drizzle
          .select({ one: sql`1` })
          .from(combatantsTable)
          .innerJoin(charactersTable, eq(charactersTable.id, combatantsTable.characterId))
          // Route sous le garde global : userId toujours résolu ici
          .where(and(eq(combatantsTable.encounterId, enc.id), eq(charactersTable.ownerId, userId!)))
          .limit(1)
          .get();
        if (!isInEncounter) {
          return reply.code(403).send({ error: "Vous n'êtes pas dans cette rencontre" });
        }
      }

      const rows = drizzle
        .select(cols(combatantsTable))
        .from(combatantsTable)
        .where(eq(combatantsTable.encounterId, enc.id))
        .all();
      let combatants = sortCombatants(rows.map(mapCombatant));
      // L'ordre a pu bouger depuis la dernière avance (un monstre tombé, un
      // renfort, un combattant relevé par sa fiche) : le tour se ressource sur
      // SON combattant avant d'être servi — et la réparation, s'il y en a une,
      // est annoncée aux écrans qui n'ont pas encore relu.
      const turn = settleTurn(drizzle, enc.id, combatants, userId ?? undefined);

      // Privacy: non-GM players can only see HP/AC for their own combatants.
      // For everyone else, redact those fields — enemy monsters keep a vague
      // "how it looks" tier instead of numbers, ALLY monsters keep theirs (the
      // table reads an ally like a PC — the camp is the choice, not a secret).
      // The table view keeps the same split and leaves characters whole.
      if (tableView) {
        combatants = combatants.map((c) => (c.type === 'monster' ? redactCombatantForView(c) : c));
      } else if (!gm) {
        // Find this user's character IDs in the party
        const myCharIds = new Set(
          (
            drizzle
              .select({ id: charactersTable.id })
              .from(charactersTable)
              .where(
                and(
                  eq(charactersTable.partyId, enc.party_id),
                  eq(charactersTable.ownerId, userId!),
                ),
              )
              .all() as any[]
          ).map((r) => r.id),
        );
        combatants = combatants.map((c) => {
          if (c.characterId !== null && myCharIds.has(c.characterId)) return c; // own combatant
          if (c.type === 'monster') return redactCombatantForView(c);
          // Joueurs vus par un autre joueur : la vie est rédigée, mais l'état
          // APPARENT « à terre » reste une info de table (le SRD le montre à
          // tous) — indicateur dérivé côté serveur, même philosophie que le
          // feeling des monstres : l'état sans les nombres (#168).
          const dying = !c.defeated && (c.hitPoints ?? 0) <= 0 ? true : undefined;
          return {
            ...c,
            hitPoints: null,
            maxHitPoints: null,
            armorClass: null,
            ...(dying !== undefined ? { dying } : {}),
          };
        });
      }

      const detail: EncounterDetail = {
        ...mapEncounter(enc),
        turnIndex: turn.turnIndex,
        combatants,
      };
      // ETag : la fiche polle le détail de SA rencontre active ; hors tour et
      // hors coup, le corps est stable → 304. Même garantie anti-fuite
      // inter-lecteurs que la liste (le hash couvre le corps servi).
      return sendCachedJson(req, reply, { encounter: detail });
    },
  );

  // ===== Update encounter (GM only): name, status, outcome, round, turnIndex =====
  app.patch(
    '/encounters/:id',
    { schema: { body: UpdateEncounterBody } },
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: PatchEncounterPayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = getEncounterForGM(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      const body = req.body || {};
      const values: Record<string, unknown> = {};
      if (body.name !== undefined) values.name = body.name.trim();
      if (body.status !== undefined) {
        if (!['setup', 'active', 'ended'].includes(body.status))
          return reply
            .code(400)
            .send({ error: apiMsg(req, "Statut invalide ('setup' | 'active' | 'ended')") });
        values.status = body.status;
      }
      // Issue du combat : une clé de l'échelle partagée, ou null pour l'effacer.
      // Elle ne vit que sur un combat TERMINÉ — la requête peut clore et
      // renseigner d'un seul mouvement ({ status: 'ended', outcome }) : l'écran
      // de table reçoit la fin ET son issue dans le même événement.
      const nextStatus = body.status ?? enc.status;
      if (body.outcome !== undefined) {
        if (body.outcome !== null && !isCombatOutcome(body.outcome))
          return reply.code(400).send({
            error: apiMsg(
              req,
              "Issue invalide ('epic_win' | 'win' | 'stop' | 'flee' | 'loss' | 'terrible_loss')",
            ),
          });
        if (body.outcome !== null && nextStatus !== 'ended')
          return reply
            .code(400)
            .send({ error: apiMsg(req, "L'issue se renseigne sur un combat terminé") });
        values.outcome = body.outcome;
      }
      if (body.round !== undefined) {
        if (!Number.isInteger(body.round) || body.round < 0)
          return reply.code(400).send({ error: apiMsg(req, 'round doit être un entier ≥ 0') });
        values.round = body.round;
      }
      if (body.turnIndex !== undefined) {
        if (!Number.isInteger(body.turnIndex) || body.turnIndex < 0)
          return reply.code(400).send({ error: apiMsg(req, 'turnIndex doit être un entier ≥ 0') });
        values.turnIndex = body.turnIndex;
        // Le MD place le tour À LA MAIN : le rang décidé fait foi, l'épingle
        // d'avant ne doit pas le ramener à son combattant.
        values.turnCombatantId = null;
      }
      // Clôture : l'horodatage se pose au passage vers « terminé » — jamais sur
      // une retouche d'issue (l'écran de table y lit « vient de finir »). Rouvrir
      // efface la fin : le combat repris n'a plus d'issue ni de date de clôture.
      // GOTCHA drizzle : `.set()` ne lit que les PROPRIÉTÉS de la table — une
      // clé `ended_at` (nom de colonne) serait ignorée en silence ; c'est aussi
      // pourquoi turnCombatantId se pose par son nom camelCase.
      if (nextStatus === 'ended' && enc.status !== 'ended') {
        values.endedAt = sql`(datetime('now'))`;
      } else if (nextStatus !== 'ended' && enc.status === 'ended') {
        values.outcome = null;
        values.endedAt = null;
      }

      if (Object.keys(values).length === 0) {
        return reply.code(400).send({ error: apiMsg(req, 'no fields to update') });
      }
      drizzle.update(encountersTable).set(values).where(eq(encountersTable.id, enc.id)).run();
      settleTurn(drizzle, enc.id);

      const row = getEncounter(drizzle, enc.id);
      bus.emitChange({
        type: 'combat:change',
        partyId: enc.party_id,
        encounterId: enc.id,
        action: 'turn',
        actorUserId: userId,
      });
      // Webhooks de table — les TRANSITIONS seules (une retouche d'issue sur
      // un combat déjà clos ne rejoue rien) ; un tour placé à la main par le
      // MD est un changement de tour comme un autre — sauf quand la même
      // requête démarre le combat : le premier tour est déjà parti.
      const justStarted = nextStatus === 'active' && enc.status === 'setup';
      if (justStarted) {
        notifyCombatWebhook(enc, 'combat.started');
        notifyTurnWebhook(row);
      }
      if (nextStatus === 'ended' && enc.status !== 'ended') {
        notifyCombatWebhook(enc, 'combat.ended', { outcome: row.outcome ?? null });
      }
      if (nextStatus !== 'ended' && enc.status === 'ended') {
        notifyCombatWebhook(enc, 'combat.reopened', { status: nextStatus });
      }
      if (body.turnIndex !== undefined && nextStatus === 'active' && !justStarted)
        notifyTurnWebhook(row);
      return reply.send({ encounter: mapEncounter(row) });
    },
  );

  // ===== Delete encounter (GM only) =====
  app.delete(
    '/encounters/:id',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = getEncounterForGM(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      drizzle.delete(encountersTable).where(eq(encountersTable.id, enc.id)).run();
      bus.emitChange({
        type: 'combat:change',
        partyId: enc.party_id,
        encounterId: enc.id,
        action: 'turn',
        actorUserId: userId,
      });
      return reply.code(204).send();
    },
  );
}
