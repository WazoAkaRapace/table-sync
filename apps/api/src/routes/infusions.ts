/**
 * Imprégnations d'artificier — état des objets imprégnés et actions.
 *
 *  GET    /characters/:id/infusions          → imprégnations connues, plafond,
 *                                             objets imprégnés et leurs porteurs,
 *                                             objets créés
 *  POST   /characters/:id/infusions/imbue    → imprégner 1 unité d'une ligne de
 *                                             SA fiche (l'objet devient sa version
 *                                             magique, même emplacement), ou poser
 *                                             une imprégnation qui CRÉE son objet
 *                                             en le nommant
 *  POST   /characters/:id/infusions/release  → retirer l'imprégnation d'un objet,
 *                                             où qu'il soit porté, ou celle d'un
 *                                             objet créé
 *
 * Propriétaire ou MD uniquement : les imprégnations se suivent sur la fiche de
 * l'artificier. Rien d'automatique côté règles — le joueur choisit quand il
 * imprègne (RAW : fin d'un repos long) ; l'API garde les limites (niveau 2,
 * plafond d'objets — COMMUN aux deux familles —, une imprégnation par objet,
 * objet non magique).
 *
 * Événements : `inventory:change action 'infuse' | 'release'` sur chaque fiche
 * touchée (la sienne, ou celle du porteur d'un objet prêté), `character:change
 * action 'stats'` (CA du résumé), et la CA des combatants de chaque porteur
 * est remirée dans la transaction de l'écriture (armure ou bouclier imprégné).
 * Un objet CRÉÉ ne touche ni inventaire ni CA : seul `character:change action
 * 'sheet'` part (la ligne de trait a changé).
 */

import {
  artificerInfusedItems,
  artificerInfusionsKnown,
  findArtificerInfusion,
} from '@table-sync/shared/artificerInfusions';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { getDb } from '../db/index.ts';
import { ImbueBody, ReleaseBody } from '../validation.ts';
import { characterFeatures } from '../db/schema.ts';
import { requireCharacterAccess } from './lib/access.ts';
import {
  type ImbueOutcome,
  artificerLevelOf,
  createdInfusionObjects,
  emitCreatedObjectChange,
  emitInfusionChange,
  imbueInventoryObject,
  infusedObjectsOf,
  mirrorInfusionAc,
  placeInfusionObject,
  releaseCreatedObject,
  releaseInfusedObject,
  sweepOrphanInfusedItems,
} from './lib/infusions.ts';
import { apiMsg } from './messages.ts';

const OWNER_OR_GM = {
  access: 'owner-or-gm',
  forbiddenMsg: 'Réservé au propriétaire ou au MD',
} as const;

/** Ids de catalogue (lignes de trait) du personnage qui sont des imprégnations connues. */
function knownInfusionIds(drizzle: ReturnType<typeof getDrizzle>, characterId: number): string[] {
  return drizzle
    .select({ catalogId: characterFeatures.catalogId })
    .from(characterFeatures)
    .where(eq(characterFeatures.characterId, characterId))
    .all()
    .map((r) => r.catalogId)
    .filter((id): id is string => !!id && findArtificerInfusion(id) !== null);
}

/**
 * Un flux d'imprégnation DANS la transaction native (convention DB du repo :
 * elle se garde en fermeture et s'exécute à l'appel — drizzle joint la
 * transaction ambiante). La CA du traqueur suit DANS la transaction : l'objet
 * et sa valeur de combat changent ensemble (armure ou bouclier imprégné).
 */
function runInfusionFlow(userId: number, flow: () => ImbueOutcome): ImbueOutcome {
  const run = getDb().transaction(() => {
    const outcome = flow();
    if (outcome.ok) mirrorInfusionAc(outcome.holderCharacterIds, userId);
    return outcome;
  });
  return run();
}

/** L'échec d'un flux devient la réponse (vrai : elle est partie). */
function sendFailure(
  req: FastifyRequest,
  reply: FastifyReply,
  outcome: ImbueOutcome,
): outcome is Extract<ImbueOutcome, { ok: false }> {
  if (outcome.ok) return false;
  reply.code(outcome.status).send({ error: apiMsg(req, outcome.error) });
  return true;
}

export async function infusionRoutes(app: FastifyInstance) {
  // ---------- État des imprégnations d'un artificier ----------
  app.get(
    '/characters/:id/infusions',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const ctx = requireCharacterAccess(req, reply, Number(req.params.id), OWNER_OR_GM);
      if (ctx === null) return;
      const drizzle = getDrizzle();
      // Un objet imprégné sorti de tout inventaire (jeté, consommé) libère sa
      // place : le nettoyage se fait ici, à chaque lecture de l'état.
      sweepOrphanInfusedItems(drizzle);
      const level = artificerLevelOf(drizzle, ctx.char.id);
      return reply.send({
        artificierLevel: level,
        knownMax: artificerInfusionsKnown(level),
        infusedMax: artificerInfusedItems(level),
        known: knownInfusionIds(drizzle, ctx.char.id),
        objects: infusedObjectsOf(drizzle, ctx.char.id),
        created: createdInfusionObjects(drizzle, ctx.char.id),
      });
    },
  );

  // ---------- Imprégner un objet de sa fiche, ou poser une imprégnation qui crée son objet ----------
  app.post(
    '/characters/:id/infusions/imbue',
    { onRequest: [(app as any).authenticate], schema: { body: ImbueBody } },
    async (
      req: FastifyRequest<{
        Params: { id: string };
        Body: { infusionId: string; inventoryId?: number; object?: string };
      }>,
      reply: FastifyReply,
    ) => {
      const ctx = requireCharacterAccess(req, reply, Number(req.params.id), OWNER_OR_GM);
      if (ctx === null) return;
      const infusion = findArtificerInfusion(req.body.infusionId);
      if (!infusion) return reply.code(400).send({ error: apiMsg(req, 'Imprégnation inconnue') });
      const drizzle = getDrizzle();
      // L'imprégnation doit être CONNUE (ligne de trait du catalogue).
      if (!knownInfusionIds(drizzle, ctx.char.id).includes(infusion.id)) {
        return reply
          .code(400)
          .send({ error: apiMsg(req, 'Cette imprégnation n’est pas apprise par le personnage') });
      }
      // Sans cible d'inventaire (Réplique d'objet magique, Serviteur homoncule,
      // Bottes du sentier sinueux), l'imprégnation crée son objet : le joueur
      // le nomme, il prend une place dans le plafond.
      const created = !infusion.target;
      if (!created && req.body.inventoryId === undefined) {
        return reply
          .code(400)
          .send({ error: apiMsg(req, 'Cette imprégnation s’applique à un objet de l’inventaire') });
      }
      const outcome = runInfusionFlow(ctx.userId, () =>
        created
          ? placeInfusionObject(drizzle, {
              artificierId: ctx.char.id,
              infusion,
              object: req.body.object ?? '',
            })
          : imbueInventoryObject(drizzle, {
              artificierId: ctx.char.id,
              partyId: ctx.char.party_id ?? null,
              userId: ctx.userId,
              inventoryId: req.body.inventoryId ?? 0,
              infusion,
            }),
      );
      if (sendFailure(req, reply, outcome)) return;
      if (created) emitCreatedObjectChange(ctx.char.party_id, ctx.char.id, ctx.userId);
      else {
        emitInfusionChange(
          ctx.char.party_id,
          outcome.holderCharacterIds,
          ctx.userId,
          'infuse',
          outcome.itemName,
        );
      }
      return reply.code(200).send({ ok: true, itemName: outcome.itemName });
    },
  );

  // ---------- Retirer l'imprégnation d'un objet, ou celle d'un objet créé ----------
  app.post(
    '/characters/:id/infusions/release',
    { onRequest: [(app as any).authenticate], schema: { body: ReleaseBody } },
    async (
      req: FastifyRequest<{
        Params: { id: string };
        Body: { itemId: number } | { featureId: number };
      }>,
      reply: FastifyReply,
    ) => {
      const ctx = requireCharacterAccess(req, reply, Number(req.params.id), OWNER_OR_GM);
      if (ctx === null) return;
      // Par ligne de trait : un objet CRÉÉ par une imprégnation sans cible.
      const byLine = !('itemId' in req.body);
      const outcome = runInfusionFlow(ctx.userId, () =>
        byLine
          ? releaseCreatedObject(getDrizzle(), {
              artificierId: ctx.char.id,
              featureId: (req.body as { featureId: number }).featureId,
            })
          : releaseInfusedObject(getDrizzle(), {
              artificierId: ctx.char.id,
              itemId: (req.body as { itemId: number }).itemId,
            }),
      );
      if (sendFailure(req, reply, outcome)) return;
      if (byLine) emitCreatedObjectChange(ctx.char.party_id, ctx.char.id, ctx.userId);
      else {
        emitInfusionChange(
          ctx.char.party_id,
          outcome.holderCharacterIds,
          ctx.userId,
          'release',
          outcome.itemName,
        );
      }
      return reply.code(200).send({ ok: true, itemName: outcome.itemName });
    },
  );
}
