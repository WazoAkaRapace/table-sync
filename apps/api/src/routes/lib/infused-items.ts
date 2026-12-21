/**
 * Objet imprégné d'artificier — la ligne d'objet elle-même : création (copie
 * dérivée de l'objet ordinaire, nom « +N », bonus magique, illustration à
 * lui), éligibilité de l'objet de base, retour à l'ordinaire sur place quand
 * le modèle custom a disparu. Les FLUX (imprégner, retirer, balayer, fin
 * d'imprégnation) vivent dans infusions.ts, qui importe ce fichier — jamais
 * l'inverse.
 */

import { MUNDANE_WEAPONS, resolveMagicArmorBase } from '@table-sync/shared';
import {
  type ArtificerInfusion,
  type ArtificerInfusionProblem,
  infusionTargetProblem,
} from '@table-sync/shared/artificerInfusions';
import { ARTIFICER_INFUSIONS_EN } from '@table-sync/shared/artificerInfusions.en';
import { copyFileSync, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import type { getDrizzle } from '../../db/drizzle.ts';
import { getItemImagesDir } from '../../db/index.ts';
import { cols } from '../../db/projections.ts';
import { inventory, items } from '../../db/schema.ts';

type Drizzle = ReturnType<typeof getDrizzle>;

/** L'objet ordinaire dont dérive un objet imprégné (undefined s'il a disparu). */
export function baseItemOf(drizzle: Drizzle, infused: any): any | undefined {
  if (!infused.derived_from_item_id) return undefined;
  return drizzle
    .select(cols(items))
    .from(items)
    .where(eq(items.id, infused.derived_from_item_id))
    .get() as any;
}

export const baseName = (base: any): string => base.name_fr ?? base.name ?? '';

/** Retire le « +N » d'un nom d'objet imprégné. */
export const stripBonus = (s: string | null | undefined): string =>
  (s ?? '').replace(/\s*\+\d\s*$/, '');

/** Fiches qui portent un objet (une ligne d'inventaire par pile). */
export function holdersOf(drizzle: Drizzle, itemId: number): number[] {
  const rows = drizzle
    .select({ characterId: inventory.characterId })
    .from(inventory)
    .where(eq(inventory.itemId, itemId))
    .all();
  return [...new Set(rows.map((r) => r.characterId))];
}

/** Supprime l'illustration téléversée d'un objet (si elle existe). */
function unlinkIllustration(imageUrl: string | null | undefined): void {
  if (!imageUrl) return;
  const file = join(getItemImagesDir(), imageUrl);
  if (existsSync(file)) unlinkSync(file);
}

/** Supprime des objets imprégnés — avec l'illustration qui leur appartenait. */
export function deleteInfusedItems(
  drizzle: Drizzle,
  rows: Array<{ id: number; image_url?: string | null }>,
): void {
  for (const row of rows) unlinkIllustration(row.image_url);
  if (rows.length > 0) {
    drizzle
      .delete(items)
      .where(
        inArray(
          items.id,
          rows.map((r) => r.id),
        ),
      )
      .run();
  }
}

/**
 * Sans objet de base — le modèle custom a été supprimé —, l'objet imprégné
 * redevient ORDINAIRE sur place : marque, bonus et « +N » retirés, ses lignes
 * d'inventaire ne bougent pas. Renvoie ses porteurs.
 */
export function stripInfusedItem(drizzle: Drizzle, infused: any): number[] {
  const holders = holdersOf(drizzle, infused.id);
  drizzle
    .update(items)
    .set({
      infusionId: null,
      magicBonus: null,
      name: stripBonus(infused.name),
      nameFr: infused.name_fr ? stripBonus(infused.name_fr) : null,
    })
    .where(eq(items.id, infused.id))
    .run();
  return holders;
}

/** Objet imprégné orphelin identique (même base, même imprégnation, même auteur) —
 *  réutilisé au lieu de recréer une ligne à chaque cycle imbibe/retrait. */
export function reusableInfusedItem(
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
export function createInfusedItem(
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
  copyIllustration(drizzle, base, inserted.id);
  return inserted.id;
}

/**
 * L'illustration téléversée de l'objet de base (objets custom) devient celle
 * de l'objet imprégné — un fichier À LUI : le dérivé ne partage jamais le
 * fichier du modèle, que la suppression de celui-ci efface. La route d'image
 * sert le vrai type d'après les octets, l'extension du nom n'importe pas.
 */
function copyIllustration(drizzle: Drizzle, base: any, derivedId: number): void {
  if (!base.image_url) return;
  const dir = getItemImagesDir();
  const source = join(dir, base.image_url);
  if (!existsSync(source)) return;
  mkdirSync(dir, { recursive: true });
  const file = `${derivedId}.jpg`;
  copyFileSync(source, join(dir, file));
  drizzle.update(items).set({ imageUrl: file }).where(eq(items.id, derivedId)).run();
}

/** Message FR de la raison d'inéligibilité (messages.ts porte sa traduction EN). */
const PROBLEM_FR: Record<ArtificerInfusionProblem, string> = {
  'already-infused': 'Cet objet est déjà imprégné',
  magical: 'L’imprégnation exige un objet non magique',
  'not-weapon': 'Cette imprégnation exige une arme',
  'not-thrown': 'Cette imprégnation exige une arme avec la propriété lancer',
  'not-armor': 'Cette imprégnation exige une armure ou un bouclier',
  'not-body-armor': 'Cette imprégnation exige une armure (pas un bouclier)',
  'not-shield': 'Cette imprégnation exige un bouclier',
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
    armor_family?: string | null;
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
    armorFamily: base.armor_family ?? null,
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
