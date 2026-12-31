/**
 * Routes combattants (combatants) — déplacées à l'identique depuis
 * routes/combat.ts (phase 4d, déplacement pur) : ajout monstres (groupes,
 * masquage, jets de PV), ajout PJ (naissance bête en forme sauvage #148,
 * push « lance ton initiative »), initiative (joueur pour soi, groupes),
 * suppression (groupe entier). La mise à jour PV/conditions/CA (PATCH
 * /combatants/:cid) vit dans update.ts.
 *
 * R4 hérité documenté : import de '../character-spell-effects.ts'
 * (trackerAcOf — même formule CA que mirrorAcToCombatants), couplage
 * préexistant au découpage, extraction routes/lib prévue en phase 4b.
 */

import type {
  AddMonsterPayload,
  AddNpcPayload,
  AddPlayerPayload,
  SetInitiativePayload,
} from '@table-sync/shared';
import { abilityModifier, rollHitPoints } from '@table-sync/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { getDb } from '../../db/index.ts';
import { cols } from '../../db/projections.ts';
import {
  characters as charactersTable,
  combatants as combatantsTable,
  monsters,
} from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';
import {
  AddMonsterBody,
  AddNpcBody,
  AddPlayerBody,
  NoBody,
  SetInitiativeBody,
} from '../../validation.ts';
import { trackerAcOf } from '../character-spell-effects.ts';
import { isPartyGM } from '../lib/membership.ts';
import { settleTurn } from '../lib/turn.ts';
import { apiMsg } from '../messages.ts';
import {
  getCombatant,
  getCombatantForGM,
  getEncounterForGM,
  getEncounterForUser,
  mapCombatant,
  notifyCombatWebhook,
  pushSafe,
} from './shared.ts';

/**
 * Pied commun des TROIS ajouts (monstre, PNJ, PJ) — R5 anti-clone : la
 * relecture des rangs créés, la pose du tour et l'événement vivaient en trois
 * exemplaires. Le tour se ressource AVANT l'événement : un renfort se glisse
 * dans les rangs sans déplacer le tour en cours, puis l'annonce part.
 */
function settleAndRows(
  drizzle: ReturnType<typeof getDrizzle>,
  enc: { id: number; party_id: number },
  userId: number,
  createdIds: number[],
) {
  settleTurn(drizzle, enc.id);
  const rows = drizzle
    .select(cols(combatantsTable))
    .from(combatantsTable)
    .where(inArray(combatantsTable.id, createdIds))
    .orderBy(combatantsTable.id)
    .all();
  bus.emitChange({
    type: 'combat:change',
    partyId: enc.party_id,
    encounterId: enc.id,
    action: 'add',
    actorUserId: userId,
  });
  return rows;
}

const replyAdded = (reply: FastifyReply, rows: any[]) =>
  reply.code(201).send({ combatants: rows.map(mapCombatant) });

export async function combatantRoutes(app: FastifyInstance) {
  // ===== Add monster combatant (GM only) =====
  app.post(
    '/encounters/:id/combatants/monster',
    { schema: { body: AddMonsterBody } },
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: AddMonsterPayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = getEncounterForGM(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      const body = req.body || ({} as AddMonsterPayload);
      if (!body.monsterSlug)
        return reply.code(400).send({ error: apiMsg(req, 'monsterSlug requis') });

      const monster = drizzle
        .select(cols(monsters))
        .from(monsters)
        .where(eq(monsters.slug, body.monsterSlug))
        .get() as any;
      if (!monster)
        return reply
          .code(404)
          .send({ error: apiMsg(req, 'Monstre introuvable dans le catalogue') });

      // Garde de périmètre (PR2 monstres personnalisés) : un custom vit dans
      // son groupe — il n'est pas ajoutable à la rencontre d'une autre table.
      if (monster.origin === 'custom' && monster.party_id !== enc.party_id) {
        return reply
          .code(404)
          .send({ error: apiMsg(req, 'Monstre introuvable dans le catalogue') });
      }

      const abilities = monster.abilities_json ? JSON.parse(monster.abilities_json) : { dex: 10 };
      const dexMod = abilityModifier(abilities.dex ?? 10);
      const count = Math.max(1, Math.min(body.count ?? 1, 50));
      const name = (body.name || monster.name_fr).trim();

      // Parse CON modifier for HP rolls (hit dice + CON mod per die)
      const conMod = abilityModifier(abilities.con ?? 10);

      // Check if there's already a group of this monster type in this encounter.
      // If so, new combatants join the existing group (same initiative).
      const existingGroup = drizzle
        .select({
          group_id: combatantsTable.groupId,
          initiative: combatantsTable.initiative,
          sort_order: combatantsTable.sortOrder,
          name_hidden: combatantsTable.nameHidden,
          side: combatantsTable.side,
        })
        .from(combatantsTable)
        .where(
          and(
            eq(combatantsTable.encounterId, enc.id),
            eq(combatantsTable.monsterSlug, monster.slug),
            sql`${combatantsTable.groupId} IS NOT NULL`,
          ),
        )
        .limit(1)
        .get() as any;

      // Camp: un renfort sans intention hérite du camp de sa bande ; une
      // intention EXPLICITE qui contredit le groupe ne rejoint PAS ce groupe
      // — « Frêne » allié sur le même bloc de stats que les gobelins ennemis
      // ouvre SA propre bande au lieu de retourner la leur (un groupe ne se
      // coupe jamais entre les deux camps, et un ajout ne retourne jamais
      // des ennemis par surprise).
      const groupSide = (existingGroup?.side as AddMonsterPayload['side'] | null) ?? 'enemy';
      const side = body.side ?? groupSide;
      const joinsGroup =
        existingGroup !== undefined && existingGroup !== null && side === groupSide;

      // GM mask: explicit intent covers every member of the group; a late
      // joiner without intent (flag absent) inherits the group's mask —
      // mais un combattant qui n'entre PAS dans la bande (camp contradictoire)
      // ne lui doit rien : il arrive sans masque.
      const nameHidden =
        body.nameHidden !== undefined
          ? body.nameHidden
            ? 1
            : 0
          : joinsGroup
            ? (existingGroup?.name_hidden ?? 0)
            : 0;

      // Unique group id — Date.now() alone can collide when two different
      // monster types are added within the same millisecond, which would
      // wrongly merge them into one group.
      const groupId =
        (joinsGroup ? existingGroup?.group_id : undefined) ??
        Date.now() * 1000 + Math.floor(Math.random() * 1000);
      const sortOrder = (joinsGroup ? existingGroup?.sort_order : undefined) ?? groupId;
      const sharedInitiative = joinsGroup ? (existingGroup?.initiative ?? null) : null;

      // Create N independent combatants sharing a group_id.
      // Each rolls its own HP from the hit dice formula for variety.
      // If joining an existing group, inherit its initiative.
      const createdIds: number[] = [];
      getDb().transaction(() => {
        for (let i = 0; i < count; i++) {
          const hp = rollHitPoints(monster.hit_dice, monster.hit_points ?? 1, conMod);
          const { id } = drizzle
            .insert(combatantsTable)
            .values({
              encounterId: enc.id,
              type: 'monster',
              monsterSlug: monster.slug,
              name,
              nameHidden,
              side,
              count,
              groupId,
              initiative: sharedInitiative,
              initiativeBonus: dexMod,
              armorClass: monster.armor_class ?? 10,
              hitPoints: hp,
              maxHitPoints: hp,
              sortOrder,
            })
            .returning({ id: combatantsTable.id })
            .get();
          createdIds.push(id);
        }
      })();

      // Le fan-out du masque ne vise QUE la bande qu'on rejoint — un masque
      // explicite réaligne le groupe entier (les membres partagent un nom à
      // l'écran, un groupe à moitié masqué montrerait le vrai nom aux
      // joueurs) ; un ajout indépendant (camp contraire) ne doit JAMAIS
      // retoucher la visibilité des ennemis existants.
      if (
        body.nameHidden !== undefined &&
        joinsGroup &&
        existingGroup &&
        existingGroup.name_hidden !== nameHidden
      ) {
        drizzle
          .update(combatantsTable)
          .set({ nameHidden })
          .where(
            and(
              eq(combatantsTable.encounterId, enc.id),
              eq(combatantsTable.groupId, existingGroup.group_id),
            ),
          )
          .run();
      }

      // Un renfort qui rejoint sa bande hérite de son initiative et se glisse
      // dans les rangs : le tour en cours reste à son combattant.
      return replyAdded(reply, settleAndRows(drizzle, enc, userId, createdIds));
    },
  );

  // ===== Add a stat-block-less NPC combatant (GM only) =====
  // Un participant sans bloc de statistiques : un nom, une CA et des PV posés
  // à la main — « Frêne » le garde du corps comme « Grand-mère Massote ».
  // Type 'monster' (le CHECK ne connaît que player/monster) avec monsterSlug
  // NULL : tout l'affichage tolère déjà l'absence de bloc (pas de bouton
  // stats, pas de fiche liée). Le camp se pose à l'ajout — un PNJ allié se
  // range chez les héros à l'écran de table et garde ses PV servis aux joueurs.
  app.post(
    '/encounters/:id/combatants/npc',
    { schema: { body: AddNpcBody } },
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: AddNpcPayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = getEncounterForGM(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      const body = req.body || ({} as AddNpcPayload);
      const name = (body.name || '').trim();
      if (!name) return reply.code(400).send({ error: apiMsg(req, 'Nom du participant requis') });
      const maxHp = Math.max(1, Math.round(body.maxHitPoints || 1));
      const armorClass = Math.max(0, Math.round(body.armorClass ?? 10));
      const count = Math.max(1, Math.min(body.count ?? 1, 50));
      const nameHidden = body.nameHidden ? 1 : 0;
      const side = body.side ?? 'enemy';

      // count > 1 forme un groupe — initiative partagée, suppression d'un
      // bloc, masque qui se propage : les mêmes règles qu'une bande de monstres.
      const groupId = count > 1 ? Date.now() * 1000 + Math.floor(Math.random() * 1000) : null;
      const createdIds: number[] = [];
      getDb().transaction(() => {
        for (let i = 0; i < count; i++) {
          const { id } = drizzle
            .insert(combatantsTable)
            .values({
              encounterId: enc.id,
              type: 'monster',
              monsterSlug: null,
              name,
              nameHidden,
              side,
              count,
              groupId,
              // Pas de caractéristiques connues : initiative à lancer à la main.
              initiative: null,
              initiativeBonus: 0,
              armorClass,
              hitPoints: maxHp,
              maxHitPoints: maxHp,
              sortOrder: groupId ?? Date.now(),
            })
            .returning({ id: combatantsTable.id })
            .get();
          createdIds.push(id);
        }
      })();

      // Un renfort en pleine partie se glisse dans les rangs : le tour en
      // cours reste à son combattant.
      return replyAdded(reply, settleAndRows(drizzle, enc, userId, createdIds));
    },
  );

  // ===== Add player combatant (GM only) =====
  app.post(
    '/encounters/:id/combatants/player',
    { schema: { body: AddPlayerBody } },
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: AddPlayerPayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = getEncounterForGM(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      const body = req.body || ({} as AddPlayerPayload);
      // Accept a batch (characterIds) or a single legacy characterId
      const characterIds = body.characterIds?.length
        ? body.characterIds
        : body.characterId
          ? [body.characterId]
          : [];
      if (characterIds.length === 0)
        return reply.code(400).send({ error: apiMsg(req, 'characterId requis') });

      const chars = drizzle
        .select(cols(charactersTable))
        .from(charactersTable)
        .where(inArray(charactersTable.id, characterIds))
        .all() as any[];
      if (chars.length !== characterIds.length) {
        return reply.code(404).send({ error: apiMsg(req, 'Personnage introuvable') });
      }
      if (chars.some((char) => char.party_id !== enc.party_id)) {
        return reply.code(400).send({ error: apiMsg(req, 'Personnage pas dans ce groupe') });
      }
      // Hidden characters are inactive — they don't join fights
      if (chars.some((char) => char.hidden)) {
        return reply
          .code(400)
          .send({ error: apiMsg(req, 'Personnage caché — il ne peut pas rejoindre un combat') });
      }

      const createdIds: number[] = [];
      getDb().transaction(() => {
        for (const char of chars) {
          const dexMod = abilityModifier(char.dexterity ?? 10);
          // Ajout PENDANT une forme sauvage : le combatant NAÎT bête (nom, PV
          // et CA de la forme) — mêmes valeurs que la route wild-shape écrit
          // sur les combatants existants, sinon le traqueur affiche la fiche
          // humaine et les miroirs (mirrorAcToCombatants saute les formes)
          // ne le rattrapent jamais.
          let name = char.name;
          let hp = char.current_hp ?? 1;
          let maxHp = char.max_hp ?? 1;
          let ac: number;
          if (char.wild_shape_slug) {
            const beast = drizzle
              .select({ name_fr: monsters.nameFr, armor_class: monsters.armorClass })
              .from(monsters)
              .where(eq(monsters.slug, char.wild_shape_slug))
              .get() as any;
            if (beast) {
              name = `${char.name} (${beast.name_fr ?? char.wild_shape_slug})`;
              hp = char.wild_shape_hp ?? hp;
              maxHp = char.wild_shape_max_hp ?? maxHp;
              ac = beast.armor_class ?? 10;
            } else {
              ac = trackerAcOf(char);
            }
          } else {
            // CA d'ajout = équipement + effets de sort actifs, override GAGNE —
            // la même formule que mirrorAcToCombatants : création et miroirs ne
            // peuvent pas diverger.
            ac = trackerAcOf(char);
          }

          const { id } = drizzle
            .insert(combatantsTable)
            .values({
              encounterId: enc.id,
              type: 'player',
              characterId: char.id,
              name,
              count: 1,
              initiativeBonus: dexMod,
              armorClass: ac,
              hitPoints: hp,
              maxHitPoints: maxHp,
              sortOrder: Date.now(),
            })
            .returning({ id: combatantsTable.id })
            .get();
          createdIds.push(id);
        }
      })();
      const rows = settleAndRows(drizzle, enc, userId, createdIds);
      // --- Push « lance ton initiative » : c'est ici que le combat démarre
      // pour les joueurs (le MD ne peut pas lancer tant que tout le monde
      // n'a pas répondu) — un envoi par propriétaire, vers sa fiche, le lien
      // profond `?combat=init` ouvre la saisie d'initiative.
      const firstCharByOwner = new Map<number, number>();
      for (const char of chars) {
        if (!firstCharByOwner.has(char.owner_id)) firstCharByOwner.set(char.owner_id, char.id);
      }
      for (const [ownerId, characterId] of firstCharByOwner) {
        pushSafe(
          ownerId,
          {
            kind: 'initiative',
            title: { fr: '⚔ Le combat se prépare !', en: '⚔ Combat is starting!' },
            body: {
              fr: `« ${enc.name} » — lance ton initiative !`,
              en: `"${enc.name}" — roll your initiative!`,
            },
            url: `/party/${enc.party_id}/character/${characterId}?combat=init`,
            tag: `init:${enc.id}`,
          },
          // Rattrapable : la rencontre attend l'initiative, mais un push
          // livré après la fin du combat n'est que du bruit.
          { ttl: 600, urgency: 'high' },
        );
      }
      // Webhooks de table : UN événement pour l'ajout (pas un par
      // propriétaire) — « l'ambuscade se prépare », côté lumières.
      notifyCombatWebhook(enc, 'combat.initiative.requested', {
        characters: chars.map((char) => ({ id: char.id, name: char.name })),
      });
      return replyAdded(reply, rows);
    },
  );

  // ===== Set initiative (player for own combatant, or GM for any) =====
  app.patch(
    '/encounters/:id/combatants/:cid/initiative',
    { schema: { body: SetInitiativeBody } },
    async (
      req: FastifyRequest<{ Params: { id: string; cid: string }; Body: SetInitiativePayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = await getEncounterForUser(req, reply);
      if (ctx === null) return;
      const { userId, enc } = ctx;
      const drizzle = getDrizzle();

      const combatant = getCombatant(drizzle, Number(req.params.cid));
      if (!combatant || combatant.encounter_id !== enc.id) {
        return reply.code(404).send({ error: apiMsg(req, 'Combattant introuvable') });
      }

      // Authorization: GM can set any; player can only set their own combatant
      const gm = isPartyGM(enc.party_id, userId);
      if (!gm) {
        const char = combatant.character_id
          ? (drizzle
              .select({ owner_id: charactersTable.ownerId })
              .from(charactersTable)
              .where(eq(charactersTable.id, combatant.character_id))
              .get() as any)
          : null;
        if (!char || char.owner_id !== userId) {
          return reply
            .code(403)
            .send({ error: apiMsg(req, 'Vous ne pouvez modifier que votre propre initiative') });
        }
      }

      const body = req.body || ({} as SetInitiativePayload);
      const initiative = Math.max(0, Math.min(40, Math.round(body.initiative)));

      // If this combatant is part of a group, set initiative for ALL members
      // (grouped monsters share initiative).
      if (combatant.group_id) {
        drizzle
          .update(combatantsTable)
          .set({ initiative })
          .where(
            and(
              eq(combatantsTable.encounterId, enc.id),
              eq(combatantsTable.groupId, combatant.group_id),
            ),
          )
          .run();
      } else {
        drizzle
          .update(combatantsTable)
          .set({ initiative })
          .where(eq(combatantsTable.id, combatant.id))
          .run();
      }
      // Une initiative corrigée déplace des rangs : le tour suit son combattant.
      settleTurn(drizzle, enc.id);

      bus.emitChange({
        type: 'combat:change',
        partyId: enc.party_id,
        encounterId: enc.id,
        action: 'initiative',
        actorUserId: userId,
      });
      return reply.send({ ok: true });
    },
  );
  // ===== Delete combatant (GM only). If grouped, deletes entire group. =====
  app.delete(
    '/combatants/:cid',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { cid: string } }>, reply: FastifyReply) => {
      const ctx = getCombatantForGM(req, reply, Number(req.params.cid));
      if (ctx === null) return;
      const { userId, combatant, enc } = ctx;
      const drizzle = getDrizzle();

      // If grouped, delete ALL members of the group (they were added together)
      if (combatant.group_id) {
        drizzle
          .delete(combatantsTable)
          .where(
            and(
              eq(combatantsTable.encounterId, combatant.encounter_id),
              eq(combatantsTable.groupId, combatant.group_id),
            ),
          )
          .run();
      } else {
        drizzle.delete(combatantsTable).where(eq(combatantsTable.id, combatant.id)).run();
      }
      // Un retrait décale tout le monde d'un cran : le tour suit son combattant
      // — ou passe au suivant quand c'était le sien.
      settleTurn(drizzle, enc.id);
      bus.emitChange({
        type: 'combat:change',
        partyId: enc.party_id,
        encounterId: enc.id,
        action: 'remove',
        actorUserId: userId,
      });
      return reply.code(204).send();
    },
  );
}
