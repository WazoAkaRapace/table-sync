/**
 * Character ↔ Feature routes: free-form traits (class / racial / background /
 * feat / custom) with {{template}} variables in the description.
 *
 * Ownership rules:
 *  - GET    /characters/:id/features     → any party member
 *  - POST   /characters/:id/features     → owner or GM (any party member may read;
 *                                           only the owner or GM may modify)
 *  - PATCH  /character-features/:featureId → owner or GM (resolved via the feature row)
 *  - DELETE /character-features/:featureId → owner or GM
 *
 * All mutations emit a `character:change` sync event.
 *
 * A KNOWN artificer infusion ends with the LAST row that knows it: deleting
 * that row (or changing its catalog id away from the infusion) reverts every
 * item the infusion had imbued, wherever carried — see endKnownInfusion
 * (lib/infusion-endings.ts).
 */

import type {
  CreateCharacterFeaturePayload,
  PatchCharacterFeaturePayload,
  ReorderPayload,
} from '@table-sync/shared';
import { isArtificerInfusionId } from '@table-sync/shared/artificerInfusions';
import { classFeatureResourceMax, findClassFeature } from '@table-sync/shared/classFeatures';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { getDb } from '../db/index.ts';
import { cols } from '../db/projections.ts';
import { characterFeatures, characters } from '../db/schema.ts';
import { bus } from '../sync/bus.ts';
import { attachCharacterClasses } from './lib/character-classes.ts';
import { mapCharacter, mapFeature } from './lib/mappers.ts';
import { checkCharacterAccess, requireCharacterAccess } from './lib/access.ts';
import {
  announceReleasedInfusions,
  endKnownInfusion,
  type ReleasedInfusion,
} from './lib/infusion-endings.ts';
import { requireUser } from './lib/membership.ts';
import { apiMsg } from './messages.ts';
import { CreateCharacterFeatureBody, NoBody, UpdateCharacterFeatureBody } from '../validation.ts';

/** Traits « Faveur de pacte » MUTEX (Occultiste niveau 3) : poser l'une retire les autres. */
const PACT_BOON_IDS = new Set([
  'occultiste-faveur-lame',
  'occultiste-faveur-chaine',
  'occultiste-faveur-grimoire',
]);

/**
 * Fetch the (feature, character) pair for a character_features row.
 * Used by PATCH/DELETE to resolve ownership before mutating.
 * Returns null if the feature row doesn't exist.
 */
function getFeatureWithCharacter(featureId: number): { feature: any; char: any } | null {
  const drizzle = getDrizzle();
  const feature = drizzle
    .select(cols(characterFeatures))
    .from(characterFeatures)
    .where(eq(characterFeatures.id, featureId))
    .get() as any;
  if (!feature) return null;
  const char = drizzle
    .select(cols(characters))
    .from(characters)
    .where(eq(characters.id, feature.character_id))
    .get() as any;
  if (!char) return null;
  return { feature, char };
}

/** Contrat d'accès éditeur des traits — identique aux 4 routes d'écriture. */
const FEATURE_EDITOR_ACCESS = {
  access: 'owner-or-gm',
  requireMember: true,
  forbiddenMsg: 'only the owner or GM can modify features',
} as const;

/**
 * Porte « trait par id » (PATCH/DELETE /character-features/:featureId) :
 * 404 « feature not found », puis owner/MD (requireMember). Renvoie null
 * après avoir envoyé la réponse — l'appelant fait `return`.
 */
function getFeatureForEditor(
  req: FastifyRequest,
  reply: FastifyReply,
  featureId: number,
): { userId: number; feature: any; char: any; drizzle: ReturnType<typeof getDrizzle> } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const drizzle = getDrizzle();
  const resolved = getFeatureWithCharacter(featureId);
  if (!resolved) {
    reply.code(404).send({ error: apiMsg(req, 'feature not found') });
    return null;
  }
  const { feature, char } = resolved;
  if (!checkCharacterAccess(req, reply, char, userId, FEATURE_EDITOR_ACCESS)) return null;
  return { userId, feature, char, drizzle };
}

/**
 * Ressource partagée — rattachement manuel (`poolOwnerId`) : doit désigner une
 * AUTRE ligne de trait du MÊME personnage (celle qui porte le compteur).
 * Répond 400 et renvoie `{ ok: false }` sinon. `value` vaut undefined quand le
 * champ est absent de la charge utile (PATCH : on ne touche pas au lien).
 */
function resolvePoolOwner(
  req: FastifyRequest,
  reply: FastifyReply,
  charId: number,
  selfId: number,
  raw: unknown,
): { ok: true; value: number | null | undefined } | { ok: false } {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null) return { ok: true, value: null };
  const id = Number(raw);
  const target = Number.isInteger(id)
    ? getDrizzle()
        .select({ characterId: characterFeatures.characterId })
        .from(characterFeatures)
        .where(eq(characterFeatures.id, id))
        .get()
    : undefined;
  if (id === selfId || !target || target.characterId !== charId) {
    reply.code(400).send({
      error: apiMsg(req, 'le compteur partagé doit être un autre trait de ce personnage'),
    });
    return { ok: false };
  }
  return { ok: true, value: id };
}

export async function characterFeatureRoutes(app: FastifyInstance) {
  // ---------- List a character's features ----------
  app.get(
    '/characters/:id/features',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const access = requireCharacterAccess(req, reply, Number(req.params.id), {
        access: 'member-visible',
      });
      if (!access) return;
      const { char } = access;
      const drizzle = getDrizzle();

      const rows = drizzle
        .select(cols(characterFeatures))
        .from(characterFeatures)
        .where(eq(characterFeatures.characterId, char.id))
        .orderBy(characterFeatures.sortOrder, characterFeatures.createdAt)
        .all();

      return reply.send({ features: rows.map(mapFeature) });
    },
  );

  // ---------- Create a feature for a character ----------
  app.post(
    '/characters/:id/features',
    { schema: { body: CreateCharacterFeatureBody } },
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: CreateCharacterFeaturePayload }>,
      reply: FastifyReply,
    ) => {
      const access = requireCharacterAccess(req, reply, Number(req.params.id), {
        ...FEATURE_EDITOR_ACCESS,
      });
      if (!access) return;
      const { char, userId } = access;
      const drizzle = getDrizzle();

      const body = req.body || ({} as CreateCharacterFeaturePayload);
      if (!body.title?.trim()) {
        return reply.code(400).send({ error: apiMsg(req, 'title is required') });
      }

      // Ressource partagée : rattachement manuel à un compteur existant. Une
      // utilisation rattachée n'a PAS de compteur propre — elle puise dans le sien.
      const pool = resolvePoolOwner(req, reply, char.id, 0, body.poolOwnerId);
      if (!pool.ok) return;
      const poolOwnerId = pool.value ?? null;
      const attached = poolOwnerId !== null;

      const category = body.category ?? 'custom';
      const description = body.description ?? null;
      const catalogId = body.catalogId ?? null;
      // From the catalog without an explicit counterMax: derive it from the
      // SRD formula at the character's current level (null = no counter).
      let counterMax = attached ? null : (body.counterMax ?? null);
      if (counterMax === null && catalogId) {
        const def = findClassFeature(catalogId);
        if (def) {
          // Multiclassage : la formule s'évalue avec les lignes de classe
          // (chaque capacité suit le niveau de SA classe, pas le total).
          attachCharacterClasses([char]);
          counterMax = classFeatureResourceMax(def, mapCharacter(char));
        }
      }
      const counterCurrent = counterMax ?? null; // initialize to max
      const resetType = attached ? null : (body.resetType ?? null);

      // Compute sort_order as MAX(sort_order)+1 for this character (0 if none yet).
      const maxSort = (
        drizzle
          .select({
            max_sort: sql<number>`coalesce(max(${characterFeatures.sortOrder}), -1)`,
          })
          .from(characterFeatures)
          .where(eq(characterFeatures.characterId, char.id))
          .get() as any
      ).max_sort;
      const sortOrder = maxSort + 1;

      // NB : getDb().transaction(fn) RETOURNE la fonction transaction — il faut
      // l'invoquer (pattern `})();`, cf. inventory.ts / auth.ts).
      const inserted = getDb().transaction(() => {
        // MUTEX Faveur de pacte (Occultiste niveau 3) : poser l'une des trois
        // retire les deux autres — un occultiste n'a qu'une seule faveur (SRD).
        if (catalogId && PACT_BOON_IDS.has(catalogId)) {
          drizzle
            .delete(characterFeatures)
            .where(
              and(
                eq(characterFeatures.characterId, char.id),
                inArray(
                  characterFeatures.catalogId,
                  [...PACT_BOON_IDS].filter((i) => i !== catalogId),
                ),
              ),
            )
            .run();
        }

        return drizzle
          .insert(characterFeatures)
          .values({
            characterId: char.id,
            title: body.title.trim(),
            category,
            description,
            catalogId,
            resetType,
            counterMax,
            counterCurrent,
            poolOwnerId,
            sortOrder,
          })
          .returning({ id: characterFeatures.id })
          .get();
      })();
      const id = inserted.id;

      const row = drizzle
        .select(cols(characterFeatures))
        .from(characterFeatures)
        .where(eq(characterFeatures.id, id))
        .get();

      bus.emitChange({
        type: 'character:change',
        partyId: char.party_id,
        characterId: char.id,
        action: 'sheet',
        actorUserId: userId,
      });
      return reply.code(201).send({ feature: mapFeature(row) });
    },
  );

  // ---------- Update a feature ----------
  app.patch(
    '/character-features/:featureId',
    { schema: { body: UpdateCharacterFeatureBody } },
    async (
      req: FastifyRequest<{ Params: { featureId: string }; Body: PatchCharacterFeaturePayload }>,
      reply: FastifyReply,
    ) => {
      const ctx = getFeatureForEditor(req, reply, Number(req.params.featureId));
      if (ctx === null) return;
      const { userId, feature, char, drizzle } = ctx;

      const body = req.body || {};
      const values: Record<string, unknown> = {};
      if (body.title !== undefined) values.title = body.title;
      if (body.category !== undefined) values.category = body.category;
      if (body.description !== undefined) values.description = body.description;
      if (body.catalogId !== undefined) {
        values.catalogId = body.catalogId;
        // La ligne cesse de connaître cette imprégnation : l'objet que celle-ci
        // avait créé n'a plus de ligne pour le suivre — sa place se libère. Y
        // compris vers une AUTRE imprégnation : un nom posé ne change pas de
        // maître (il comptait pour la nouvelle et lui interdisait de poser le
        // sien).
        if (body.catalogId !== feature.catalog_id) values.infusedObject = null;
      }
      if (body.resetType !== undefined) values.resetType = body.resetType;
      if (body.counterMax !== undefined) {
        values.counterMax = body.counterMax;
        // If setting a new max and current is null or exceeds new max, reset to max
        if (
          body.counterMax !== null &&
          (feature.counter_current === null || feature.counter_current > body.counterMax)
        ) {
          values.counterCurrent = body.counterMax;
        }
        // If removing the counter (null), also clear current
        if (body.counterMax === null) {
          values.counterCurrent = null;
        }
      }
      if (body.counterCurrent !== undefined) values.counterCurrent = body.counterCurrent;
      // Ressource partagée : le rattachement efface le compteur propre — le
      // trait puise dans celui de son porteur. Traité APRÈS les champs compteur :
      // une charge utile portant les deux retient le rattachement.
      if (body.poolOwnerId !== undefined) {
        const pool = resolvePoolOwner(req, reply, char.id, feature.id, body.poolOwnerId);
        if (!pool.ok) return;
        values.poolOwnerId = pool.value ?? null;
        if (pool.value != null) {
          values.counterMax = null;
          values.counterCurrent = null;
          values.resetType = null;
        }
      }
      if (Object.keys(values).length === 0) {
        return reply.code(400).send({ error: apiMsg(req, 'no fields to update') });
      }
      // La ligne cesse de connaître une imprégnation (catalogue changé) : même
      // loi que sa suppression — les objets qu'elle imprégnait redeviennent
      // ordinaires où qu'ils soient portés. La transaction native se garde en
      // fermeture et s'exécute à l'appel.
      const unlearns =
        isArtificerInfusionId(feature.catalog_id) &&
        body.catalogId !== undefined &&
        body.catalogId !== feature.catalog_id;
      const update = getDb().transaction((): ReleasedInfusion[] => {
        const released = endKnownInfusion(
          drizzle,
          char.id,
          unlearns ? feature.catalog_id : null,
          feature.id,
          userId,
        );
        drizzle
          .update(characterFeatures)
          .set(values)
          .where(eq(characterFeatures.id, feature.id))
          .run();
        return released;
      });
      announceReleasedInfusions(char.party_id, update(), userId);

      const row = drizzle
        .select(cols(characterFeatures))
        .from(characterFeatures)
        .where(eq(characterFeatures.id, feature.id))
        .get();

      bus.emitChange({
        type: 'character:change',
        partyId: char.party_id,
        characterId: char.id,
        action: 'sheet',
        actorUserId: userId,
      });
      return reply.send({ feature: mapFeature(row) });
    },
  );

  // ---------- Reorder one category group ----------
  // The traits grid keeps its category sections: each is its own drag arena,
  // so the client sends ONE group's ids and the server rewrites
  // sort_order = index for those rows only (ordering matters within a
  // category after grouping — interleaved values across groups are fine).
  app.patch(
    '/characters/:id/features/order',
    async (
      req: FastifyRequest<{ Params: { id: string }; Body: ReorderPayload }>,
      reply: FastifyReply,
    ) => {
      const access = requireCharacterAccess(req, reply, Number(req.params.id), {
        ...FEATURE_EDITOR_ACCESS,
      });
      if (!access) return;
      const { char, userId } = access;
      const drizzle = getDrizzle();

      const body = req.body || ({} as ReorderPayload);
      const order = [
        ...new Set(
          (Array.isArray(body.order) ? body.order : []).map(Number).filter(Number.isInteger),
        ),
      ];
      if (order.length === 0)
        return reply.code(400).send({ error: apiMsg(req, 'order is required') });

      // Every id must belong to this character
      const owned = new Set(
        (
          drizzle
            .select({ id: characterFeatures.id })
            .from(characterFeatures)
            .where(inArray(characterFeatures.id, order))
            .all() as any[]
        ).map((r) => r.id),
      );
      if (order.some((id) => !owned.has(id))) {
        return reply
          .code(400)
          .send({ error: apiMsg(req, 'feature does not belong to this character') });
      }

      getDb().transaction(() => {
        order.forEach((id, index) => {
          drizzle
            .update(characterFeatures)
            .set({ sortOrder: index })
            .where(eq(characterFeatures.id, id))
            .run();
        });
      })();

      bus.emitChange({
        type: 'character:change',
        partyId: char.party_id,
        characterId: char.id,
        action: 'sheet',
        actorUserId: userId,
      });
      return reply.send({ ok: true });
    },
  );

  // ---------- Delete a feature ----------
  app.delete(
    '/character-features/:featureId',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: { featureId: string } }>, reply: FastifyReply) => {
      const ctx = getFeatureForEditor(req, reply, Number(req.params.featureId));
      if (ctx === null) return;
      const { userId, feature, char, drizzle } = ctx;

      // Ressource partagée : les utilisations rattachées à cette ligne
      // redeviennent des traits ordinaires. La colonne porte ON DELETE SET
      // NULL (0046) — le détachement explicite ne dépend pas de sa présence.
      // Une imprégnation CONNUE s'en va avec sa ligne (« Oublier » dans la
      // section des imprégnations, suppression depuis la grille) : les objets
      // qu'elle imprégnait redeviennent ordinaires où qu'ils soient portés, et
      // la CA du traqueur suit — DANS la transaction ; les porteurs sont
      // prévenus APRÈS le commit.
      const forget = getDb().transaction((): ReleasedInfusion[] => {
        const released = endKnownInfusion(drizzle, char.id, feature.catalog_id, feature.id, userId);
        drizzle
          .update(characterFeatures)
          .set({ poolOwnerId: null })
          .where(eq(characterFeatures.poolOwnerId, feature.id))
          .run();
        drizzle.delete(characterFeatures).where(eq(characterFeatures.id, feature.id)).run();
        return released;
      });
      announceReleasedInfusions(char.party_id, forget(), userId);
      bus.emitChange({
        type: 'character:change',
        partyId: char.party_id,
        characterId: char.id,
        action: 'sheet',
        actorUserId: userId,
      });
      return reply.code(204).send();
    },
  );
}
