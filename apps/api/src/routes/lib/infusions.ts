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
 */

import { classLevelOf, MUNDANE_WEAPONS, resolveMagicArmorBase } from '@table-sync/shared';
import {
  type ArtificerInfusedObject,
  type ArtificerInfusion,
  type ArtificerInfusionProblem,
  artificerInfusedItems,
  findArtificerInfusion,
  infusionBonusAt,
  infusionTargetProblem,
} from '@table-sync/shared/artificerInfusions';
import { ARTIFICER_INFUSIONS_EN } from '@table-sync/shared/artificerInfusions.en';
import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { getDrizzle } from '../../db/drizzle.ts';
import { cols } from '../../db/projections.ts';
import {
  characterClasses,
  characters,
  inventory,
  items,
  storageLocations,
} from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';
import { mirrorAcToCombatants } from './ac-mirror.ts';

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

/**
 * Supprime les objets imprégnés sortis de tout inventaire (jetés, supprimés),
 * et termine ceux dont l'artificier a disparu par un autre chemin que sa
 * fiche (la clé pose NULL à sa suppression) : l'objet redevient ordinaire chez
 * qui le porte ; sans objet de base, il reste un simple objet custom.
 */
export function sweepOrphanInfusedItems(drizzle: Drizzle): void {
  drizzle
    .delete(items)
    .where(
      and(
        isNotNull(items.infusionId),
        notInArray(items.id, drizzle.select({ id: inventory.itemId }).from(inventory)),
      ),
    )
    .run();
  const strays = drizzle
    .select(cols(items))
    .from(items)
    .where(and(isNotNull(items.infusionId), isNull(items.infusedBy)))
    .all() as any[];
  for (const stray of strays) {
    const base = baseItemOf(drizzle, stray);
    if (base) revertInfusedItem(drizzle, stray, base);
    else drizzle.update(items).set({ infusionId: null }).where(eq(items.id, stray.id)).run();
  }
}

/** Chaque fiche touchée re-télécharge son inventaire, son résumé sa CA, le
 *  traqueur sa CA de combatant. */
export function announceInfusionChange(
  partyId: number,
  characterIds: number[],
  userId: number,
  action: 'infuse' | 'release',
  itemName: string,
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
    mirrorAcToCombatants(characterId, userId);
  }
}

/** Au niveau 10 d'artificier, les imprégnations « améliorées » passent de +1 à +2
 *  (nom et bonus) — appelé à chaque écriture des lignes de classe. */
export function refreshInfusedItemBonuses(drizzle: Drizzle, artificerId: number): number {
  const level = artificerLevelOf(drizzle, artificerId);
  const rows = drizzle
    .select(cols(items))
    .from(items)
    .where(and(eq(items.infusedBy, artificerId), isNotNull(items.infusionId)))
    .all();
  let changed = 0;
  const strip = (s: string | null): string => (s ?? '').replace(/\s*\+\d\s*$/, '');
  for (const row of rows) {
    const bonus = infusionBonusAt(findArtificerInfusion(row.infusion_id ?? '')?.effect, level);
    if (!bonus) continue;
    if ((row.magic_bonus ?? 0) === bonus && (row.name ?? '').endsWith(`+${bonus}`)) continue;
    drizzle
      .update(items)
      .set({
        magicBonus: bonus,
        name: `${strip(row.name)} +${bonus}`,
        nameFr: row.name_fr ? `${strip(row.name_fr)} +${bonus}` : null,
      })
      .where(eq(items.id, row.id))
      .run();
    changed++;
  }
  return changed;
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
    return { ok: false, status: 400, error: "Cette imprégnation ne s'applique pas à un objet" };
  }
  if (!p.partyId) {
    return { ok: false, status: 400, error: 'Le personnage n’appartient à aucun groupe' };
  }
  const level = artificerLevelOf(drizzle, p.artificierId);
  const maxObjects = artificerInfusedItems(level);
  if (maxObjects <= 0) {
    return { ok: false, status: 400, error: 'L’imprégnation demande le niveau 2 d’artificier' };
  }
  const objects = infusedObjectsOf(drizzle, p.artificierId).filter((o) => o.holders.length > 0);
  if (objects.some((o) => o.infusionId === p.infusion.id)) {
    return {
      ok: false,
      status: 409,
      error: 'Cette imprégnation est déjà posée sur un objet — retirez-la d’abord',
    };
  }
  if (objects.length >= maxObjects) {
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

/** L'objet ordinaire dont dérive un objet imprégné (undefined s'il a disparu). */
function baseItemOf(drizzle: Drizzle, infused: any): any | undefined {
  if (!infused.derived_from_item_id) return undefined;
  return drizzle
    .select(cols(items))
    .from(items)
    .where(eq(items.id, infused.derived_from_item_id))
    .get() as any;
}

const baseName = (base: any): string => base.name_fr ?? base.name ?? '';

/**
 * Chaque exemplaire imprégné cède sa place à une unité de l'objet ordinaire,
 * et l'objet imprégné disparaît — il n'existe que par son imprégnation (hors
 * catalogue, il ne doit pas rester orphelin). Renvoie les porteurs touchés.
 */
function revertInfusedItem(drizzle: Drizzle, infused: any, base: any): number[] {
  const holders = drizzle
    .select(cols(inventory))
    .from(inventory)
    .where(eq(inventory.itemId, infused.id))
    .all() as any[];
  for (const row of holders) swapUnit(drizzle, row, base.id, true);
  drizzle.delete(items).where(eq(items.id, infused.id)).run();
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
    return {
      ok: false,
      status: 409,
      error: 'L’objet de base a disparu — imprégnation inchangée',
    };
  }
  return {
    ok: true,
    itemName: baseName(base),
    holderCharacterIds: revertInfusedItem(drizzle, infused, base),
  };
}

export type ReleasedInfusion = { itemName: string; holderCharacterIds: number[] };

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
  const released: ReleasedInfusion[] = [];
  for (const row of rows) {
    const base = baseItemOf(drizzle, row);
    // Sans objet de base, l'objet imprégné reste tel quel : la clé posera
    // NULL à la suppression, le balayage en efface la marque.
    if (!base) continue;
    released.push({
      itemName: baseName(base),
      holderCharacterIds: revertInfusedItem(drizzle, row, base).filter((id) => id !== artificierId),
    });
  }
  return released;
}

/** Objet imprégné orphelin identique (même base, même imprégnation, même auteur) —
 *  réutilisé au lieu de recréer une ligne à chaque cycle imbibe/retrait. */
function reusableInfusedItem(
  drizzle: Drizzle,
  artificerId: number,
  baseItemId: number,
  infusionId: string,
): number | null {
  const hit = drizzle
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.infusedBy, artificerId),
        eq(items.infusionId, infusionId),
        eq(items.derivedFromItemId, baseItemId),
        notInArray(items.id, drizzle.select({ id: inventory.itemId }).from(inventory)),
      ),
    )
    .get();
  return hit?.id ?? null;
}

/** Crée la version magique de l'objet ordinaire (une ligne d'objet par imprégnation). */
function createInfusedItem(
  drizzle: Drizzle,
  p: {
    base: any;
    infusion: ArtificerInfusion;
    bonus: number;
    artificierId: number;
    partyId: number;
    userId: number;
  },
): number {
  const { base, infusion, bonus } = p;
  const suffix = bonus > 0 ? ` +${bonus}` : '';
  const name = `${base.name ?? ''}${suffix}`;
  const nameFr = base.name_fr ? `${base.name_fr}${suffix}` : null;
  // Arme : clé de base stable (martial/simple, polyvalence) quand l'ordinaire
  // n'en porte pas (armes SRD seedées sans base_weapon).
  const baseWeapon =
    base.base_weapon ??
    MUNDANE_WEAPONS.find((m) => m.nameEn === base.name || m.nameFr === base.name_fr)?.nameEn ??
    null;
  // Armure : CA de base NULL quand la base se résout (clé ou nom) — convention
  // SRD des objets magiques, le nom « +N » porte le bonus jusque dans la
  // projection minimale du miroir traqueur. Famille custom sans base
  // résoluble : CA explicite conservée (le bonus reste lu sur magic_bonus).
  const resolvable = resolveMagicArmorBase({
    name,
    nameFr,
    baseArmor: base.base_armor ?? null,
    armorFamily: base.armor_family ?? null,
    magicBonus: bonus,
  });
  const acBase =
    base.category === 'armor' && (resolvable.base || resolvable.shield) ? null : base.ac_base;
  const inserted = drizzle
    .insert(items)
    .values({
      source: 'custom',
      partyId: p.partyId,
      createdBy: p.userId,
      category: base.category,
      name,
      nameFr,
      rarity: base.rarity ?? 'none',
      weightKg: base.weight_kg ?? null,
      costQty: base.cost_qty ?? null,
      costUnit: base.cost_unit ?? null,
      description: infusion.description,
      descriptionEn: ARTIFICER_INFUSIONS_EN[infusion.id]?.description ?? null,
      baseWeapon,
      baseArmor: base.base_armor ?? null,
      armorFamily: base.armor_family ?? null,
      magicBonus: bonus > 0 ? bonus : null,
      damageDice: base.damage_dice ?? null,
      damageType: base.damage_type ?? null,
      twoHandedDice: base.two_handed_dice ?? null,
      acBase,
      stealthDisadvantage: base.stealth_disadvantage ? 1 : 0,
      strMin: base.str_min ?? null,
      propertiesJson: base.properties_json ?? '[]',
      aliases: base.aliases ?? null,
      imagePath: base.image_path ?? null,
      derivedFromItemId: base.id,
      infusionId: infusion.id,
      infusedBy: p.artificierId,
    })
    .returning({ id: items.id })
    .get();
  return inserted.id;
}

/** Message FR de la raison d'inéligibilité (messages.ts porte sa traduction EN). */
const PROBLEM_FR: Record<ArtificerInfusionProblem, string> = {
  'already-infused': 'Cet objet est déjà imprégné',
  magical: 'L’imprégnation exige un objet non magique',
  'not-weapon': 'Cette imprégnation exige une arme',
  'not-thrown': 'Cette imprégnation exige une arme avec la propriété lancer',
  'not-armor': 'Cette imprégnation exige une armure ou un bouclier',
  'not-focus': 'Cette imprégnation exige une baguette, un bâton ou un sceptre',
};

/** Raison pour laquelle un objet ne peut pas recevoir l'imprégnation (null = ok) —
 *  la règle vit dans le partagé (infusionTargetProblem), la fiche l'applique aussi. */
export function infusionTargetError(
  infusion: ArtificerInfusion,
  base: {
    category: string;
    name: string | null;
    name_fr: string | null;
    srd_index: string | null;
    magic_bonus: number | null;
    rarity: string | null;
    infusion_id: string | null;
    properties_json: string | null;
  },
): string | null {
  const problem = infusionTargetProblem(infusion, {
    category: base.category,
    name: base.name,
    nameFr: base.name_fr,
    srdIndex: base.srd_index,
    magicBonus: base.magic_bonus,
    rarity: base.rarity,
    infusionId: base.infusion_id,
    properties: parseProperties(base.properties_json),
  });
  return problem ? PROBLEM_FR[problem] : null;
}

function parseProperties(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
