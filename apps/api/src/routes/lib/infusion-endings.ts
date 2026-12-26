/**
 * Fins d'imprégnation d'artificier — helpers serveur.
 *
 * Quatre chemins mettent fin à des imprégnations, une seule loi : chaque objet
 * imprégné redevient ordinaire OÙ QU'IL EST PORTÉ, la CA du traqueur de chaque
 * porteur suit DANS la transaction de l'écriture, et les porteurs sont prévenus
 * APRÈS le commit (`announceReleasedInfusions`).
 *  — `releaseAllInfusionsOf` : la fiche de l'artificier est supprimée (RAW :
 *    l'imprégnation finit à la mort de l'artificier) ;
 *  — `releaseInfusionsOfBaseItem` : le modèle custom d'un objet imprégné disparaît ;
 *  — `endKnownInfusion` : la ligne de trait qui CONNAISSAIT l'imprégnation s'en
 *    va (« Oublier » dans la section, × de la grille des traits, catalogue changé).
 * Le retrait MANUEL, objet par objet, reste dans infusions.ts
 * (`releaseInfusedObject`), avec le bas niveau qu'ils partagent : ce module
 * importe de infusions.ts et de infused-items.ts, jamais l'inverse.
 */
import { findArtificerInfusion } from '@table-sync/shared/artificerInfusions';
import { and, eq, isNotNull, ne } from 'drizzle-orm';
import { cols } from '../../db/projections.ts';
import { characterFeatures, items } from '../../db/schema.ts';
import {
  type Drizzle,
  emitInfusionChange,
  mirrorInfusionAc,
  revertInfusedItem,
} from './infusions.ts';
import { baseItemOf, baseName, stripBonus, stripInfusedItem } from './infused-items.ts';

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
 * Fin d'UNE imprégnation CONNUE — la ligne `featureId` qui la connaissait
 * s'en va (« Oublier » dans la section des imprégnations, suppression depuis
 * la grille des traits, catalogue changé) : chaque objet qu'elle imprégnait
 * redevient ordinaire où qu'il soit porté, comme au retrait manuel, et la CA du
 * traqueur de chaque porteur suit. Les objets créés, eux, vivaient sur la
 * ligne : ils partent avec elle.
 *
 * La pose s'autorise dès qu'UNE ligne connaît l'imprégnation ; l'imprégnation
 * ne s'achève donc qu'avec la DERNIÈRE — deux exemplaires d'une même
 * imprégnation à cible existent par l'API générique, et la fin doit coïncider
 * avec ce qui autorise la pose. `catalogId` hors imprégnation du catalogue :
 * rien à faire. Renvoie les objets rendus, à annoncer APRÈS le commit
 * (`announceReleasedInfusions`) — à appeler DANS la transaction de l'écriture.
 */
export function endKnownInfusion(
  drizzle: Drizzle,
  artificerId: number,
  catalogId: string | null | undefined,
  featureId: number,
  userId: number,
): ReleasedInfusion[] {
  if (!catalogId || !findArtificerInfusion(catalogId)) return [];
  const stillKnown = drizzle
    .select({ id: characterFeatures.id })
    .from(characterFeatures)
    .where(
      and(
        eq(characterFeatures.characterId, artificerId),
        eq(characterFeatures.catalogId, catalogId),
        ne(characterFeatures.id, featureId),
      ),
    )
    .get();
  if (stillKnown) return [];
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
