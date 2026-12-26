/**
 * Imprégnations d'artificier — helpers serveur.
 *
 * Un objet imprégné est un objet À PART : copie dérivée de l'objet ordinaire
 * (`derived_from_item_id`, donc hors catalogue comme les exemplaires annotés),
 * nom « … +1 », bonus magique posé à l'imprégnation (`magic_bonus`), marquée
 * `infusion_id` / `infused_by`. La fiche calcule ensuite ses bonus comme pour
 * tout objet magique — rien d'artificier côté moteur.
 *
 * Les lignes d'inventaire sont des PILES (personnage, objet, emplacement) :
 * imprégner retire 1 unité de la pile ordinaire et pose 1 unité de l'objet
 * imprégné au même emplacement, équipée à l'identique — le porteur peut
 * ensuite le donner à un allié comme n'importe quel objet.
 *
 * Les imprégnations SANS cible d'inventaire (Réplique d'objet magique,
 * Serviteur homoncule, Bottes du sentier sinueux) créent leur objet : le
 * joueur le nomme en les posant, et l'objet compte dans le même plafond. Le
 * nom vit sur la ligne de trait qui connaît l'imprégnation
 * (`character_features.infused_object`, non NULL = posée) : chaque exemplaire
 * appris a le sien, et supprimer la ligne libère la place.
 *
 * Ici les FLUX (imprégner, retirer, balayer, fin d'imprégnation, événements) ;
 * la ligne d'objet elle-même (création, illustration, éligibilité, retour à
 * l'ordinaire sur place) vit dans infused-items.ts.
 */

import { classLevelOf } from '@table-sync/shared';
import {
  type ArtificerCreatedObject,
  type ArtificerInfusedObject,
  type ArtificerInfusion,
  artificerInfusedItems,
  findArtificerInfusion,
  infusionBonusAt,
} from '@table-sync/shared/artificerInfusions';
import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import {
  characterClasses,
  characterFeatures,
  characters,
  inventory,
  items,
  storageLocations,
} from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';
import { mirrorAcToCombatants } from './ac-mirror.ts';
import {
  baseItemOf,
  baseName,
  createInfusedItem,
  deleteInfusedItems,
  holdersOf,
  infusionTargetError,
  reusableInfusedItem,
  stripBonus,
  stripInfusedItem,
} from './infused-items.ts';

type Drizzle = ReturnType<typeof getDrizzle>;

/** Niveau d'artificier d'un personnage — lignes de classe, repli colonnes à plat. */
export function artificerLevelOf(drizzle: Drizzle, characterId: number): number {
  const rows = drizzle
    .select({ classKey: characterClasses.classKey, level: characterClasses.level })
    .from(characterClasses)
    .where(eq(characterClasses.characterId, characterId))
    .all();
  const flat = drizzle
    .select({
      characterClass: characters.characterClass,
      level: characters.level,
      subclass: characters.subclass,
    })
    .from(characters)
    .where(eq(characters.id, characterId))
    .get();
  return classLevelOf(
    {
      classes: rows.map((r) => ({ classKey: r.classKey, level: r.level ?? 1 })),
      characterClass: flat?.characterClass ?? null,
      level: flat?.level ?? null,
      subclass: flat?.subclass ?? null,
    },
    'Artificier',
  );
}

/** Objets imprégnés par un artificier, avec leurs porteurs. */
export function infusedObjectsOf(drizzle: Drizzle, artificerId: number): ArtificerInfusedObject[] {
  const itemRows = drizzle
    .select({
      id: items.id,
      name: items.name,
      nameFr: items.nameFr,
      infusionId: items.infusionId,
      magicBonus: items.magicBonus,
      baseItemId: items.derivedFromItemId,
    })
    .from(items)
    .where(and(eq(items.infusedBy, artificerId), isNotNull(items.infusionId)))
    .all();
  if (itemRows.length === 0) return [];
  const invRows = drizzle
    .select({
      itemId: inventory.itemId,
      inventoryId: inventory.id,
      quantity: inventory.quantity,
      equipped: inventory.equipped,
      characterId: inventory.characterId,
      characterName: characters.name,
      locationId: inventory.storageLocationId,
      locationName: storageLocations.name,
    })
    .from(inventory)
    .innerJoin(characters, eq(characters.id, inventory.characterId))
    .leftJoin(storageLocations, eq(storageLocations.id, inventory.storageLocationId))
    .where(
      inArray(
        inventory.itemId,
        itemRows.map((r) => r.id),
      ),
    )
    .all();
  return itemRows.map((it) => ({
    itemId: it.id,
    name: it.name ?? '',
    nameFr: it.nameFr ?? null,
    infusionId: it.infusionId ?? '',
    magicBonus: it.magicBonus ?? 0,
    baseItemId: it.baseItemId ?? null,
    holders: invRows
      .filter((r) => r.itemId === it.id)
      .map((r) => ({
        inventoryId: r.inventoryId,
        characterId: r.characterId,
        characterName: r.characterName ?? '',
        quantity: r.quantity,
        equipped: !!r.equipped,
        locationId: r.locationId ?? null,
        locationName: r.locationName ?? null,
      })),
  }));
}

/** Imprégnations sans cible d'inventaire qui ont créé leur objet : une ligne
 *  de trait par objet posé — le nom saisi vaut pose. */
export function createdInfusionObjects(
  drizzle: Drizzle,
  characterId: number,
): ArtificerCreatedObject[] {
  return drizzle
    .select({
      featureId: characterFeatures.id,
      infusionId: characterFeatures.catalogId,
      object: characterFeatures.infusedObject,
    })
    .from(characterFeatures)
    .where(
      and(
        eq(characterFeatures.characterId, characterId),
        isNotNull(characterFeatures.infusedObject),
      ),
    )
    .all()
    .map((r) => ({
      featureId: r.featureId,
      infusionId: r.infusionId ?? '',
      object: r.object ?? '',
    }));
}

/** Places prises dans le plafond d'objets imprégnés : les objets encore portés
 *  (hors de tout inventaire = place libre, balayée à la lecture) et les objets créés. */
const placesTaken = (
  objects: ArtificerInfusedObject[],
  created: ArtificerCreatedObject[],
): number => objects.filter((o) => o.holders.length > 0).length + created.length;

/**
 * Supprime les objets imprégnés sortis de tout inventaire (jetés, supprimés),
 * et termine ceux dont l'artificier a disparu par un autre chemin que sa
 * fiche (la clé pose NULL à sa suppression) : l'objet redevient ordinaire chez
 * qui le porte ; sans objet de base, il redevient un objet custom ordinaire
 * sur place (bonus et « +N » retirés).
 */
export function sweepOrphanInfusedItems(drizzle: Drizzle): void {
  const orphans = drizzle
    .select({ id: items.id, imageUrl: items.imageUrl })
    .from(items)
    .where(
      and(
        isNotNull(items.infusionId),
        notInArray(items.id, drizzle.select({ id: inventory.itemId }).from(inventory)),
      ),
    )
    .all();
  deleteInfusedItems(
    drizzle,
    orphans.map((o) => ({ id: o.id, image_url: o.imageUrl })),
  );
  const strays = drizzle
    .select(cols(items))
    .from(items)
    .where(and(isNotNull(items.infusionId), isNull(items.infusedBy)))
    .all() as any[];
  for (const stray of strays) {
    const base = baseItemOf(drizzle, stray);
    if (base) revertInfusedItem(drizzle, stray, base);
    else stripInfusedItem(drizzle, stray);
  }
}

/** Événements d'une écriture d'imprégnation : chaque fiche touchée re-télécharge
 *  son inventaire et son résumé (CA). */
export function emitInfusionChange(
  partyId: number,
  characterIds: number[],
  userId: number,
  action: 'infuse' | 'release',
  itemName = '',
): void {
  for (const characterId of characterIds) {
    bus.emitChange({
      type: 'inventory:change',
      partyId,
      characterId,
      action,
      itemName,
      actorUserId: userId,
    });
    bus.emitChange({
      type: 'character:change',
      partyId,
      characterId,
      action: 'stats',
      actorUserId: userId,
    });
  }
}

/** Événement d'une imprégnation qui CRÉE son objet : seule la ligne de trait a
 *  changé (ni inventaire ni CA) — données privées de fiche. */
export function emitCreatedObjectChange(
  partyId: number,
  characterId: number,
  userId: number,
): void {
  bus.emitChange({
    type: 'character:change',
    partyId,
    characterId,
    action: 'sheet',
    actorUserId: userId,
  });
}

/** CA des combatants de chaque fiche touchée (armure ou bouclier imprégné) —
 *  DANS la transaction de l'écriture : l'objet et sa valeur de combat
 *  changent ensemble (un miroir joué après commit restait en suspens si la
 *  réponse n'arrivait pas, et rien ne le reprenait). */
export function mirrorInfusionAc(characterIds: number[], userId: number): void {
  for (const characterId of characterIds) mirrorAcToCombatants(characterId, userId);
}

/** Les deux, pour une écriture DÉJÀ commitée (remise à niveau des objets
 *  imprégnés au passage d'un niveau de classe). */
export function announceInfusionChange(
  partyId: number,
  characterIds: number[],
  userId: number,
  action: 'infuse' | 'release',
  itemName = '',
): void {
  emitInfusionChange(partyId, characterIds, userId, action, itemName);
  mirrorInfusionAc(characterIds, userId);
}

/** Au niveau 10 d'artificier, les imprégnations « améliorées » passent de +1 à +2
 *  (nom et bonus) — appelé à chaque écriture des lignes de classe. Renvoie les
 *  fiches qui PORTENT un objet modifié (inventaire et CA à rafraîchir). */
export function refreshInfusedItemBonuses(drizzle: Drizzle, artificerId: number): number[] {
  const level = artificerLevelOf(drizzle, artificerId);
  const rows = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.infusedBy, artificerId), isNotNull(items.infusionId)))
    .all();
  const holders = new Set<number>();
  for (const row of rows) {
    const bonus = infusionBonusAt(findArtificerInfusion(row.infusion_id ?? '')?.effect, level);
    if (!bonus) continue;
    if ((row.magic_bonus ?? 0) === bonus && (row.name ?? '').endsWith(`+${bonus}`)) continue;
    drizzle
      .update(items)
      .set({
        magicBonus: bonus,
        name: `${stripBonus(row.name)} +${bonus}`,
        nameFr: row.name_fr ? `${stripBonus(row.name_fr)} +${bonus}` : null,
      })
      .where(eq(items.id, row.id))
      .run();
    for (const holderId of holdersOf(drizzle, row.id)) holders.add(holderId);
  }
  return [...holders];
}

export type ImbueOutcome =
  | { ok: true; itemName: string; holderCharacterIds: number[] }
  | { ok: false; status: number; error: string };

/**
 * Échange des unités d'une ligne d'inventaire contre un autre objet, au même
 * emplacement (notes et équipement suivent) : UNE unité par défaut (imprégner
 * une unité d'une pile), TOUTES pour un retour à l'ordinaire — une ligne
 * imprégnée grossie à la main au « + » ne perd rien. Si la ligne source garde
 * des unités, sa pile résiduelle rend l'équipement à la nouvelle (une seule
 * armure portée par ligne — la CA garde UNE armure équipée) ; la ligne
 * d'accueil qui existe déjà prend l'équipement des unités qui arrivent.
 */
function swapUnit(drizzle: Drizzle, row: any, newItemId: number, all = false): void {
  const moved = all ? row.quantity : 1;
  if (row.quantity > moved) {
    drizzle
      .update(inventory)
      .set(
        row.equipped
          ? { quantity: row.quantity - moved, equipped: 0 }
          : { quantity: row.quantity - moved },
      )
      .where(eq(inventory.id, row.id))
      .run();
  } else {
    drizzle.delete(inventory).where(eq(inventory.id, row.id)).run();
  }
  drizzle
    .insert(inventory)
    .values({
      characterId: row.character_id,
      itemId: newItemId,
      quantity: moved,
      equipped: row.equipped,
      notes: row.notes ?? null,
      storageLocationId: row.storage_location_id ?? null,
    })
    .onConflictDoUpdate({
      target: [inventory.characterId, inventory.itemId, inventory.storageLocationId],
      set: {
        quantity: sql`${inventory.quantity} + ${moved}`,
        equipped: row.equipped ? 1 : inventory.equipped,
        // Les notes des unités qui arrivent ne se perdent pas dans la fusion :
        // la ligne d'accueil garde les siennes si elle en a, sinon prend les leurs.
        notes: sql`COALESCE(NULLIF(TRIM(${inventory.notes}), ''), excluded.notes)`,
      },
    })
    .run();
}

/** Imprègne UNE unité d'une ligne d'inventaire — à appeler DANS une transaction. */
export function imbueInventoryObject(
  drizzle: Drizzle,
  p: {
    artificierId: number;
    partyId: number | null;
    userId: number;
    inventoryId: number;
    infusion: ArtificerInfusion;
  },
): ImbueOutcome {
  if (!p.infusion.target) {
    return { ok: false, status: 400, error: 'Cette imprégnation ne s’applique pas à un objet' };
  }
  if (!p.partyId) {
    return { ok: false, status: 400, error: 'Le personnage n’appartient à aucun groupe' };
  }
  const level = artificerLevelOf(drizzle, p.artificierId);
  const maxObjects = artificerInfusedItems(level);
  if (maxObjects <= 0) {
    return { ok: false, status: 400, error: 'L’imprégnation demande le niveau 2 d’artificier' };
  }
  const objects = infusedObjectsOf(drizzle, p.artificierId);
  const held = objects.filter((o) => o.holders.length > 0);
  if (held.some((o) => o.infusionId === p.infusion.id)) {
    return {
      ok: false,
      status: 409,
      error: 'Cette imprégnation est déjà posée sur un objet — retirez-la d’abord',
    };
  }
  if (placesTaken(objects, createdInfusionObjects(drizzle, p.artificierId)) >= maxObjects) {
    return {
      ok: false,
      status: 409,
      error: 'Maximum d’objets imprégnés atteint',
    };
  }
  const row = drizzle
    .select(cols(inventory))
    .from(inventory)
    .where(eq(inventory.id, p.inventoryId))
    .get() as any;
  if (!row || row.character_id !== p.artificierId) {
    return { ok: false, status: 404, error: 'inventory entry not found for this character' };
  }
  // Une ligne sans unité (un PATCH fractionnaire peut écrire une quantité de 0
  // sans supprimer la ligne) ne porte rien à échanger : rien à créer.
  if ((row.quantity ?? 0) < 1) {
    return { ok: false, status: 400, error: 'Aucune unité à imprégner sur cette ligne' };
  }
  const base = drizzle
    .select(cols(items))
    .from(items)
    .where(eq(items.id, row.item_id))
    .get() as any;
  if (!base) return { ok: false, status: 404, error: 'item not found' };
  const ineligible = infusionTargetError(p.infusion, base);
  if (ineligible) return { ok: false, status: 400, error: ineligible };

  const bonus = infusionBonusAt(p.infusion.effect, level);
  const infusedId =
    reusableInfusedItem(drizzle, p.artificierId, base.id, p.infusion.id) ??
    createInfusedItem(drizzle, {
      base,
      infusion: p.infusion,
      bonus,
      artificierId: p.artificierId,
      partyId: p.partyId,
      userId: p.userId,
    });

  // La pile ordinaire cède une unité ; l’objet imprégné se pose au même
  // emplacement (fusion si la ligne existe déjà — contrainte
  // personnage/objet/emplacement).
  swapUnit(drizzle, row, infusedId);
  const infused = drizzle
    .select(cols(items))
    .from(items)
    .where(eq(items.id, infusedId))
    .get() as any;
  return {
    ok: true,
    itemName: infused?.name_fr ?? infused?.name ?? '',
    holderCharacterIds: [p.artificierId],
  };
}

/**
 * Pose une imprégnation SANS cible d'inventaire : elle crée son objet — le
 * joueur le nomme, il prend une place dans le plafond d'objets imprégnés.
 * Chaque exemplaire appris d'une imprégnation répétable se pose séparément
 * (Réplique d'objet magique : une fois par objet reproduit) ; les autres ne se
 * posent qu'une fois. Rien à remirer : ni inventaire ni CA ne bougent — à
 * appeler DANS une transaction.
 */
export function placeInfusionObject(
  drizzle: Drizzle,
  p: { artificierId: number; infusion: ArtificerInfusion; object: string },
): ImbueOutcome {
  if (p.infusion.target) {
    return {
      ok: false,
      status: 400,
      error: 'Cette imprégnation s’applique à un objet de l’inventaire',
    };
  }
  const object = p.object.trim();
  if (!object) {
    return { ok: false, status: 400, error: 'Nommez l’objet créé par cette imprégnation' };
  }
  const level = artificerLevelOf(drizzle, p.artificierId);
  const maxObjects = artificerInfusedItems(level);
  if (maxObjects <= 0) {
    return { ok: false, status: 400, error: 'L’imprégnation demande le niveau 2 d’artificier' };
  }
  const placed = createdInfusionObjects(drizzle, p.artificierId);
  const alreadyPlaced: ImbueOutcome = {
    ok: false,
    status: 409,
    error: 'Cette imprégnation est déjà posée sur un objet — retirez-la d’abord',
  };
  if (!p.infusion.repeatable && placed.some((o) => o.infusionId === p.infusion.id)) {
    return alreadyPlaced;
  }
  if (placesTaken(infusedObjectsOf(drizzle, p.artificierId), placed) >= maxObjects) {
    return { ok: false, status: 409, error: 'Maximum d’objets imprégnés atteint' };
  }
  // Le premier exemplaire appris qui n'a pas encore créé son objet.
  const line = drizzle
    .select({ id: characterFeatures.id })
    .from(characterFeatures)
    .where(
      and(
        eq(characterFeatures.characterId, p.artificierId),
        eq(characterFeatures.catalogId, p.infusion.id),
        isNull(characterFeatures.infusedObject),
      ),
    )
    .orderBy(characterFeatures.id)
    .get();
  if (!line) return alreadyPlaced;
  drizzle
    .update(characterFeatures)
    .set({ infusedObject: object })
    .where(eq(characterFeatures.id, line.id))
    .run();
  return { ok: true, itemName: object, holderCharacterIds: [] };
}

/**
 * Retire une imprégnation qui a créé son objet : son nom quitte la ligne de
 * trait, la place se libère — à appeler DANS une transaction.
 */
export function releaseCreatedObject(
  drizzle: Drizzle,
  p: { artificierId: number; featureId: number },
): ImbueOutcome {
  const line = drizzle
    .select({ id: characterFeatures.id, object: characterFeatures.infusedObject })
    .from(characterFeatures)
    .where(
      and(
        eq(characterFeatures.id, p.featureId),
        eq(characterFeatures.characterId, p.artificierId),
        isNotNull(characterFeatures.infusedObject),
      ),
    )
    .get();
  if (!line) return { ok: false, status: 404, error: 'Imprégnation introuvable' };
  drizzle
    .update(characterFeatures)
    .set({ infusedObject: null })
    .where(eq(characterFeatures.id, line.id))
    .run();
  return { ok: true, itemName: line.object ?? '', holderCharacterIds: [] };
}
/**
 * Chaque exemplaire imprégné cède sa place à une unité de l'objet ordinaire,
 * et l'objet imprégné disparaît — il n'existe que par son imprégnation (hors
 * catalogue, il ne doit pas rester orphelin), avec l'illustration qui lui
 * appartenait. Renvoie les porteurs touchés.
 */
function revertInfusedItem(drizzle: Drizzle, infused: any, base: any): number[] {
  const holders = drizzle
    .select(cols(inventory))
    .from(inventory)
    .where(eq(inventory.itemId, infused.id))
    .all() as any[];
  for (const row of holders) swapUnit(drizzle, row, base.id, true);
  deleteInfusedItems(drizzle, [infused]);
  return [...new Set(holders.map((h) => h.character_id))];
}

/**
 * Retire l’imprégnation d’un objet, OÙ QU’IL SOIT porté (RAW : sans action,
 * à tout moment — l’objet prêté à un allié redevient ordinaire dans SA
 * fiche) — à appeler DANS une transaction.
 */
export function releaseInfusedObject(
  drizzle: Drizzle,
  p: { artificierId: number; itemId: number },
): ImbueOutcome {
  const infused = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.id, p.itemId), eq(items.infusedBy, p.artificierId)))
    .get() as any;
  if (!infused?.infusion_id) {
    return { ok: false, status: 404, error: 'Imprégnation introuvable' };
  }
  const base = baseItemOf(drizzle, infused);
  if (!base) {
    // Le modèle custom de base a été supprimé : rien vers quoi revenir —
    // l'objet redevient ordinaire sur place (un refus le laissait magique
    // sans personne pour le libérer).
    return {
      ok: true,
      itemName: stripBonus(infused.name_fr ?? infused.name),
      holderCharacterIds: stripInfusedItem(drizzle, infused),
    };
  }
  return {
    ok: true,
    itemName: baseName(base),
    holderCharacterIds: revertInfusedItem(drizzle, infused, base),
  };
}

export type ReleasedInfusion = { itemName: string; holderCharacterIds: number[] };

/** Retourne à l'ordinaire chaque objet imprégné d'une liste : par son objet de
 *  base quand il existe ; sans lui (modèle custom supprimé), sur place — le
 *  laisser tel quel gardait son bonus magique actif sans artificier pour le
 *  retirer. */
function releaseInfusedRows(drizzle: Drizzle, rows: any[]): ReleasedInfusion[] {
  return rows.map((row) => {
    const base = baseItemOf(drizzle, row);
    return {
      itemName: base ? baseName(base) : stripBonus(row.name_fr ?? row.name),
      holderCharacterIds: base
        ? revertInfusedItem(drizzle, row, base)
        : stripInfusedItem(drizzle, row),
    };
  });
}

/**
 * Fin de TOUTES les imprégnations d'un artificier — sa fiche est supprimée
 * (RAW : l'imprégnation finit à la mort de l'artificier). Chaque objet
 * imprégné redevient ordinaire où qu'il soit porté, AVANT la cascade de la
 * suppression ; les porteurs des AUTRES fiches sont retournés pour leurs
 * événements — à appeler DANS la transaction de la suppression.
 */
export function releaseAllInfusionsOf(drizzle: Drizzle, artificierId: number): ReleasedInfusion[] {
  const rows = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.infusedBy, artificierId), isNotNull(items.infusionId)))
    .all() as any[];
  // Sa fiche disparaît : l'artificier lui-même n'a pas d'événement à recevoir.
  return releaseInfusedRows(drizzle, rows).map((released) => ({
    ...released,
    holderCharacterIds: released.holderCharacterIds.filter((id) => id !== artificierId),
  }));
}

/**
 * Fin d'UNE imprégnation CONNUE — sa ligne de trait s'en va (« Oublier » dans
 * la section des imprégnations, suppression depuis la grille des traits,
 * catalogue changé) : chaque objet qu'elle imprégnait redevient ordinaire où
 * qu'il soit porté, comme au retrait manuel, et la CA du traqueur de chaque
 * porteur suit. Les objets créés, eux, vivaient sur la ligne : ils partent
 * avec elle. Renvoie les objets rendus, à annoncer APRÈS le commit
 * (`announceReleasedInfusions`) — à appeler DANS la transaction de l'écriture ;
 * `catalogId` hors imprégnation du catalogue : rien à faire.
 */
export function endKnownInfusion(
  drizzle: Drizzle,
  artificerId: number,
  catalogId: string | null | undefined,
  userId: number,
): ReleasedInfusion[] {
  if (!catalogId || !findArtificerInfusion(catalogId)) return [];
  const rows = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.infusedBy, artificerId), eq(items.infusionId, catalogId)))
    .all() as any[];
  const released = releaseInfusedRows(drizzle, rows);
  mirrorInfusionAc(
    released.flatMap((r) => r.holderCharacterIds),
    userId,
  );
  return released;
}

/** Événements d'une fin d'imprégnation connue — APRÈS le commit (la CA du
 *  traqueur, elle, a suivi dans la transaction). */
export function announceReleasedInfusions(
  partyId: number,
  released: ReleasedInfusion[],
  userId: number,
): void {
  for (const { itemName, holderCharacterIds } of released) {
    emitInfusionChange(partyId, holderCharacterIds, userId, 'release', itemName);
  }
}

/**
 * Le modèle custom d'objets imprégnés va être supprimé : chacun redevient un
 * objet custom ordinaire sur place (le modèle part — rien vers quoi revenir).
 * Renvoie les objets traités et leurs porteurs — à appeler DANS la transaction
 * de la suppression, AVANT le DELETE.
 */
export function releaseInfusionsOfBaseItem(
  drizzle: Drizzle,
  baseItemId: number,
): ReleasedInfusion[] {
  const rows = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.derivedFromItemId, baseItemId), isNotNull(items.infusionId)))
    .all() as any[];
  return rows.map((row) => ({
    itemName: stripBonus(row.name_fr ?? row.name),
    holderCharacterIds: stripInfusedItem(drizzle, row),
  }));
}
