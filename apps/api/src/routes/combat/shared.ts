/**
 * Helpers partagés du domaine combat — déplacés à l'identique depuis
 * routes/combat.ts (phase 4d, déplacement pur) : mappers de lignes (les deux
 * styles de clés snake_case/camelCase), lectures d'agrégats (rosters),
 * déclencheurs push et garde d'accès rencontre. Le tri canonique de
 * l'initiative et la règle du tour vivent dans routes/lib/turn.ts.
 */

import type {
  Combatant,
  CombatantCondition,
  CombatantType,
  CombatWebhookEvent,
  Encounter,
  EncounterRosterEntry,
  EncounterSummary,
  WebhookCombatant,
} from '@table-sync/shared';
import { HIDDEN_COMBATANT_NAME } from '@table-sync/shared';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import {
  characters as charactersTable,
  combatants as combatantsTable,
  encounters as encountersTable,
} from '../../db/schema.ts';
import { type PushPayload, type PushSendOptions, sendPushToUser } from '../../push/send.ts';
import { webhooksEnabled } from '../../webhooks/config.ts';
import { emitWebhookEvent } from '../../webhooks/outbox.ts';
import { settleTurn, sortCombatants } from '../lib/turn.ts';
import { isPartyGM, isPartyMember, requireUser } from '../lib/membership.ts';
import { apiMsg } from '../messages.ts';

// ---------- Row mappers ----------

export function parseConditions(raw: any): CombatantCondition[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Row mappers read BOTH key styles: snake_case from cols() projections and
// camelCase from `select().from(table)` rows — one mapping truth for the two
// select shapes that coexist in this file.
export function mapCombatant(row: any): Combatant {
  const type = row.type as CombatantType;
  return {
    id: row.id,
    encounterId: row.encounter_id ?? row.encounterId,
    type,
    characterId: row.character_id ?? row.characterId ?? null,
    monsterSlug: row.monster_slug ?? row.monsterSlug ?? null,
    name: row.name,
    // NULL en base = dérivé du type : un PJ est toujours allié, un monstre
    // sans camp posé reste un adversaire.
    side: (row.side as Combatant['side']) ?? (type === 'player' ? 'ally' : 'enemy'),
    nameHidden: !!(row.name_hidden ?? row.nameHidden),
    count: row.count ?? 1,
    groupId: row.group_id ?? row.groupId ?? null,
    initiative: row.initiative ?? null,
    initiativeBonus: row.initiative_bonus ?? row.initiativeBonus ?? 0,
    armorClass: row.armor_class ?? row.armorClass ?? 10,
    hitPoints: row.hit_points ?? row.hitPoints ?? 1,
    maxHitPoints: row.max_hit_points ?? row.maxHitPoints ?? 1,
    conditions: parseConditions(row.conditions),
    sortOrder: row.sort_order ?? row.sortOrder ?? 0,
    defeated: !!row.defeated,
    cardColor: row.card_color ?? row.cardColor ?? null,
  };
}

export function mapEncounter(row: any): Encounter {
  return {
    id: row.id,
    partyId: row.party_id ?? row.partyId,
    name: row.name,
    round: row.round ?? 0,
    turnIndex: row.turn_index ?? row.turnIndex ?? 0,
    status: row.status ?? 'setup',
    outcome: row.outcome ?? null,
    endedAt: row.ended_at ?? row.endedAt ?? null,
    createdAt: row.created_at ?? row.createdAt,
  };
}

export function mapEncounterSummary(
  row: any,
  roster: EncounterRosterEntry[] = [],
): EncounterSummary {
  return {
    ...mapEncounter(row),
    combatantCount: row.combatant_count ?? 0,
    roster,
  };
}

export function getEncounter(drizzle: ReturnType<typeof getDrizzle>, id: number): any {
  return drizzle
    .select(cols(encountersTable))
    .from(encountersTable)
    .where(eq(encountersTable.id, id))
    .get() as any;
}

export function getCombatant(drizzle: ReturnType<typeof getDrizzle>, id: number): any {
  return drizzle
    .select(cols(combatantsTable))
    .from(combatantsTable)
    .where(eq(combatantsTable.id, id))
    .get() as any;
}

/**
 * Rédaction d'un MONSTRE pour un lecteur qui n'est pas son MD : la vie et la
 * CA s'effacent au profit d'un palier d'état apparent, et le nom masqué
 * devient le substitut AVANT de quitter le serveur — le slug identifie le
 * monstre autant que le nom, même fuite, même rédaction. Sert aux deux
 * régimes : la vue joueur (tous les combattants rédigés hors les siens) et
 * l'écran de table (`?view=table` : monstres seuls, les personnages gardent
 * leurs chiffres).
 */
export function redactMonster(c: Combatant): Combatant {
  const feeling = apparentFeeling(c);
  return {
    ...c,
    ...(c.nameHidden ? { name: HIDDEN_COMBATANT_NAME, monsterSlug: null } : {}),
    hitPoints: null,
    maxHitPoints: null,
    armorClass: null,
    ...(feeling !== undefined ? { feeling } : {}),
  };
}

/** Un combattant NON PJ posé du côté des héros (PNJ allié, monture, invoc). */
export function isAllyCombatant(c: Pick<Combatant, 'type' | 'side'>): boolean {
  return c.type === 'monster' && c.side === 'ally';
}

/**
 * Rédaction d'un combattant pour un lecteur qui n'est pas son MD : un ALLIÉ
 * garde ses chiffres (décision produit — la table lit ses PV comme ceux d'un
 * PJ), seul le masque de nom s'applique ; un ENNEMI passe par la rédaction
 * complète (redactMonster). Sert aux deux régimes de lecture (vue joueur et
 * écran de table) : un nom masqué ne quitte jamais le serveur, quel que soit
 * le camp.
 */
export function redactCombatantForView(c: Combatant): Combatant {
  if (isAllyCombatant(c)) {
    return {
      ...c,
      ...(c.nameHidden ? { name: HIDDEN_COMBATANT_NAME, monsterSlug: null } : {}),
    };
  }
  return redactMonster(c);
}

/**
 * Palier d'état apparent d'un monstre (0 = agonie … 3 = pleine forme).
 * Gigue stable par combattant (± 8 % sur les frontières) : le même monstre
 * change toujours de mots au même ratio caché, et personne ne reconstruit
 * ses PV exacts en moyennant des lectures répétées.
 */
function apparentFeeling(c: Combatant): number | undefined {
  if (c.type !== 'monster' || c.hitPoints === null || (c.maxHitPoints ?? 0) <= 0) return undefined;
  const jitter = ((((c.id * 2654435761) >>> 0) % 100) / 100) * 0.16 - 0.08;
  const ratio = c.hitPoints / (c.maxHitPoints as number);
  return ratio > 0.72 + jitter ? 3 : ratio > 0.47 + jitter ? 2 : ratio > 0.22 + jitter ? 1 : 0;
}

/**
 * Aggregate combatants of several encounters into roster previews: characters
 * and ally NPCs first (alphabetical), then enemy groups by descending size.
 * Grouped and ungrouped monsters sharing a name are merged — the register only
 * needs "Gobelin ×6", not six rows. For non-GM viewers, masked monster names
 * become the shared placeholder — distinct hidden groups merge into one line,
 * which keeps even their count-by-type secret.
 */
export function buildRosters(
  encounterIds: number[],
  gm: boolean,
): Map<number, EncounterRosterEntry[]> {
  const byEncounter = new Map<number, Map<string, EncounterRosterEntry>>();
  if (encounterIds.length > 0) {
    const rows = getDrizzle()
      .select({
        encounter_id: combatantsTable.encounterId,
        name: combatantsTable.name,
        type: combatantsTable.type,
        side: combatantsTable.side,
        name_hidden: combatantsTable.nameHidden,
      })
      .from(combatantsTable)
      .where(inArray(combatantsTable.encounterId, encounterIds))
      .all() as any[];
    for (const row of rows) {
      const masked = !gm && row.type === 'monster' && row.name_hidden;
      const displayName = masked ? HIDDEN_COMBATANT_NAME : row.name;
      // Un allié se lit avec les personnages : le registre raconte les camps,
      // pas les types de lignes.
      const player = row.type === 'player' || (!masked && row.side === 'ally');
      const perEncounter =
        byEncounter.get(row.encounter_id) ?? new Map<string, EncounterRosterEntry>();
      const key = `${row.type}:${displayName}`;
      const entry = perEncounter.get(key) ?? {
        name: displayName,
        count: 0,
        player,
      };
      entry.count += 1;
      perEncounter.set(key, entry);
      byEncounter.set(row.encounter_id, perEncounter);
    }
  }
  const result = new Map<number, EncounterRosterEntry[]>();
  for (const [encId, perEncounter] of byEncounter) {
    result.set(
      encId,
      [...perEncounter.values()].sort((a, b) => {
        if (a.player !== b.player) return a.player ? -1 : 1;
        if (a.count !== b.count) return b.count - a.count;
        return a.name.localeCompare(b.name, 'fr');
      }),
    );
  }
  return result;
}

// ---------- Déclencheurs push (fire-and-forget, docs/push-notifications.md) ----------

/** Push fire-and-forget : un échec d'envoi ne doit jamais toucher la réponse de la route. */
export function pushSafe(userId: number, payload: PushPayload, options?: PushSendOptions): void {
  sendPushToUser(userId, payload, options).catch((err) =>
    console.warn('[push] combat:', (err as Error).message),
  );
}

/**
 * Le combattant qui tient le tour, ressourcé sur l'ordre canonique — le rang
 * seul glisse quand l'ordre bouge, le tour se ressource sur SON combattant.
 * Partagé par le push « À toi de jouer » et le webhook de tour.
 */
function currentTurnCombatant(enc: { id: number }): Combatant | undefined {
  const drizzle = getDrizzle();
  const sorted = sortCombatants(
    drizzle
      .select()
      .from(combatantsTable)
      .where(eq(combatantsTable.encounterId, enc.id))
      .all()
      .map(mapCombatant),
  );
  return sorted[settleTurn(drizzle, enc.id, sorted).turnIndex];
}

/**
 * Notification « À toi de jouer » : poussée au propriétaire du combattant qui
 * tient le tour après un démarrage ou une avance (next-turn MD comme fin de
 * tour joueur). Monstres et vaincus n'ont pas de destinataire — aucun envoi.
 * ttl 0 : livrer maintenant ou jeter, un tour dépassé ne vaut rien.
 */
export function notifyTurnPush(enc: any): void {
  if (enc?.status !== 'active') return;
  const current = currentTurnCombatant(enc);
  if (!current || current.defeated || current.type !== 'player' || !current.characterId) return;
  const owner = getDrizzle()
    .select({ owner_id: charactersTable.ownerId })
    .from(charactersTable)
    .where(eq(charactersTable.id, current.characterId))
    .get() as any;
  if (!owner) return;
  pushSafe(
    owner.owner_id,
    {
      kind: 'turn',
      title: { fr: 'À toi de jouer !', en: 'Your turn!' },
      body: {
        fr: `Au tour de ${current.name} — round ${enc.round}`,
        en: `${current.name}'s turn — round ${enc.round}`,
      },
      url: `/party/${enc.partyId}/character/${current.characterId}?tab=survival`,
      tag: `turn:${enc.id}`,
    },
    { ttl: 0, urgency: 'high' },
  );
}

// ---------- Déclencheurs webhooks de table (fire-and-forget, docs/webhooks.md) ----------

/** Une rencontre vue des deux styles de lignes du domaine (snake `cols()`, camel `select()`). */
type EncounterRef = { id: number; party_id?: number; partyId?: number };

/** L'identité d'un combattant telle qu'un webhook la reçoit : un nom masqué part masqué. */
export function webhookCombatant(c: Combatant): WebhookCombatant {
  return {
    id: c.id,
    type: c.type,
    side: c.side,
    name: c.nameHidden ? HIDDEN_COMBATANT_NAME : c.name,
    hidden: c.nameHidden,
    characterId: c.characterId,
  };
}

/**
 * Un événement de combat part vers les webhooks du groupe — APRÈS l'écriture,
 * jamais awaité, jamais levant. Un événement = UN appel ici, à côté du
 * `bus.emitChange` et du push : la liste des clés vit dans
 * @table-sync/shared (COMBAT_WEBHOOK_EVENTS). Fonctionnalité éteinte : rien.
 */
export function notifyCombatWebhook(
  enc: EncounterRef | null | undefined,
  event: CombatWebhookEvent,
  data: Record<string, unknown> = {},
): void {
  if (!enc) return;
  const partyId = enc.party_id ?? enc.partyId;
  if (partyId === undefined || !webhooksEnabled) return;
  emitWebhookEvent({ partyId, event, data, encounterId: enc.id });
}

/**
 * Le tour vient de changer : `combat.turn.started` pour QUI CONQUE le tient
 * — un monstre aussi, là où le push n'a de destinataire que pour un PJ
 * (lumières rouges au tour de l'adversaire). Rien à annoncer sans combattant.
 */
export function notifyTurnWebhook(enc: EncounterRef | null | undefined): void {
  if (!enc || !webhooksEnabled) return;
  const current = currentTurnCombatant(enc);
  if (!current) return;
  notifyCombatWebhook(enc, 'combat.turn.started', { combatant: webhookCombatant(current) });
}

/**
 * Porte « rencontre » du domaine combat : requireUser, 404 « Rencontre
 * introuvable », puis le garde propre au régime (membre simple, ou MD seul).
 * Renvoie null après avoir envoyé la réponse — l'appelant fait `return`.
 */
function getEncounterWithGuard(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
  gmOnly: boolean,
): { userId: number; enc: any } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const enc = getEncounter(getDrizzle(), Number(req.params.id));
  if (!enc) {
    reply.code(404).send({ error: apiMsg(req, 'Rencontre introuvable') });
    return null;
  }
  const allowed = gmOnly ? isPartyGM(enc.party_id, userId) : isPartyMember(enc.party_id, userId);
  if (!allowed) {
    reply.code(403).send({ error: apiMsg(req, gmOnly ? 'Réservé au MD' : 'Pas membre du groupe') });
    return null;
  }
  return { userId, enc };
}

/** Fetch encounter, verify party membership, return the encounter row or send error. */
export async function getEncounterForUser(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
): Promise<{ userId: number; enc: any } | null> {
  return getEncounterWithGuard(req, reply, false);
}

/** Porte « rencontre + MD » des routes d'écriture du domaine combat :
 *  requireUser, 404 « Rencontre introuvable », 403 « Réservé au MD ».
 *  Renvoie null après avoir envoyé la réponse — l'appelant fait `return`. */
export function getEncounterForGM(
  req: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
): { userId: number; enc: any } | null {
  return getEncounterWithGuard(req, reply, true);
}

/** Porte « combattant + MD » (PATCH/DELETE /combatants/:cid) : 404 combattant,
 *  re-lecture de sa rencontre (projection party_id/id), 403 « Réservé au MD ». */
export function getCombatantForGM(
  req: FastifyRequest,
  reply: FastifyReply,
  combatantId: number,
): { userId: number; combatant: any; enc: any } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const drizzle = getDrizzle();
  const combatant = getCombatant(drizzle, combatantId);
  if (!combatant) {
    reply.code(404).send({ error: apiMsg(req, 'Combattant introuvable') });
    return null;
  }
  const enc = drizzle
    .select({ party_id: encountersTable.partyId, id: encountersTable.id })
    .from(encountersTable)
    .where(eq(encountersTable.id, combatant.encounter_id))
    .get() as any;
  if (!isPartyGM(enc.party_id, userId)) {
    reply.code(403).send({ error: apiMsg(req, 'Réservé au MD') });
    return null;
  }
  return { userId, combatant, enc };
}
