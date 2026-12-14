/**
 * Le tour d'une rencontre suit SON combattant — pas un rang.
 *
 * `encounters.turn_index` est une POSITION dans l'ordre canonique, et cet
 * ordre bouge à chaque écriture : un vaincu part en fin de liste, un soigné y
 * revient, une initiative se corrige, un renfort rejoint sa bande, un
 * combattant se retire — jusqu'à la cascade SQL d'une suppression de
 * personnage, qu'aucune route ne voit passer. Lu seul, le rang glissait d'un
 * cran à chaque déplacement : le joueur qui tuait un monstre placé avant lui
 * perdait son tour au profit du suivant — d'une BANDE entière quand il était
 * le dernier de l'ordre (soirée du 2026-12-14, 9 gobelins, 6 PJ).
 *
 * Deux pointeurs, une seule règle. La rencontre retient le combattant du tour
 * (`turn_combatant_id`) et son cran d'annulation retient celui du tour fini
 * (`turn_snapshot.combatantId`). `settleTurn` RESSOURCE les deux à chaque
 * lecture résolue (détail de la rencontre, routes de tour, push « À toi de
 * jouer ») et après chaque écriture du domaine combat :
 *
 *  — le combattant tient encore dans la rotation → le pointeur le suit à son
 *    nouveau rang ;
 *  — il l'a quittée (vaincu, retiré) → le pointeur reste en place : son
 *    suivant prend le créneau, un mob qui tombe sur SON tour passe la main au
 *    suivant de sa bande.
 *
 * Le cran d'annulation garde en plus l'identité HISTORIQUE du tour fini,
 * même tombé : le rang suit, elle reste. L'annulation sert l'héritier du
 * créneau tant qu'il est à terre — et le combattant lui-même dès qu'il est
 * relevé. Seul un retrait définitif (ou un cran écrit avant la règle, sans
 * identité) la cède à l'héritier.
 *
 * Une écriture qui oublie de ressource ne survit pas à la lecture suivante —
 * le filet tient pour les miroirs de fiche, le repos, la forme sauvage et les
 * cascades. Une ligne héritée (sans identité) est épinglée sur place à sa
 * première lecture. La LISTE des rencontres sert le rang tel quel : il est
 * cohérent au repos, et rien ne l'y lit.
 *
 * Une réparation est une écriture de combat : elle s'annonce. Les LECTURES
 * passent l'acteur à `settleTurn` — un rang ressourcé part en
 * `combat:change`, et les écrans qui n'avaient pas encore relu se rallient
 * au lieu d'attendre leur sonde ; la lecture suivante ne réécrit rien, donc
 * n'annonce plus. Les écritures du domaine combat omettent l'acteur : elles
 * émettent leur propre événement juste après.
 */

import type { CombatantCondition } from '@table-sync/shared';
import { eq } from 'drizzle-orm';
import { getDrizzle } from '../../db/drizzle.ts';
import { combatants as combatantsTable, encounters as encountersTable } from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';

type Drizzle = ReturnType<typeof getDrizzle>;

/** Ce dont l'ordre canonique a besoin d'un combattant — rien de plus. */
export interface TurnOrderFields {
  id: number;
  name: string;
  groupId: number | null;
  initiative: number | null;
  initiativeBonus: number;
  defeated: boolean;
}

/**
 * Sort combatants by initiative (desc), then initiative bonus (desc), then
 * name (asc). Combatants with null initiative sort last.
 * This is the canonical combat order.
 */
export function sortCombatants<T extends TurnOrderFields>(combatants: T[]): T[] {
  return [...combatants].sort((a, b) => {
    // Defeated combatants always go last
    if (a.defeated !== b.defeated) return a.defeated ? 1 : -1;
    // Null initiative sorts last
    const ai = a.initiative ?? -1;
    const bi = b.initiative ?? -1;
    if (bi !== ai) return bi - ai;
    // Tie-break on initiative bonus (dex mod)
    if (b.initiativeBonus !== a.initiativeBonus) return b.initiativeBonus - a.initiativeBonus;
    // Keep grouped monsters together
    const ga = a.groupId ?? -1;
    const gb = b.groupId ?? -1;
    if (ga !== gb) return ga - gb;
    // Final tie-break: name
    return a.name.localeCompare(b.name, 'fr');
  });
}

/** Ordre canonique d'une rencontre, en projection minimale. */
export function loadTurnOrder(drizzle: Drizzle, encounterId: number): TurnOrderFields[] {
  return sortCombatants(
    (
      drizzle
        .select({
          id: combatantsTable.id,
          name: combatantsTable.name,
          groupId: combatantsTable.groupId,
          initiative: combatantsTable.initiative,
          initiativeBonus: combatantsTable.initiativeBonus,
          defeated: combatantsTable.defeated,
        })
        .from(combatantsTable)
        .where(eq(combatantsTable.encounterId, encounterId))
        .all() as Array<Omit<TurnOrderFields, 'defeated'> & { defeated: number }>
    ).map((row) => ({ ...row, defeated: !!row.defeated })),
  );
}

/** Un pointeur de tour : un rang, et le combattant qu'il désigne. */
export interface TurnPointer {
  turnIndex: number;
  turnCombatantId: number | null;
}

/**
 * La règle, pure. Le combattant désigné tient encore dans la rotation → le
 * pointeur le suit à son rang. Sinon il reste en place (borné à la liste) et
 * son héritier — celui qui a glissé dans le créneau — devient le porteur ; un
 * héritier vaincu (le courant était le dernier debout) laisse le rang seul.
 */
export function settlePointer(
  order: TurnOrderFields[],
  pointer: { turnIndex: number; turnCombatantId: number | null },
): TurnPointer {
  if (pointer.turnCombatantId !== null) {
    const at = order.findIndex((c) => c.id === pointer.turnCombatantId && !c.defeated);
    if (at >= 0) return { turnIndex: at, turnCombatantId: pointer.turnCombatantId };
  }
  const index = order.length === 0 ? 0 : Math.min(Math.max(pointer.turnIndex, 0), order.length - 1);
  const heir = order[index];
  return { turnIndex: index, turnCombatantId: heir && !heir.defeated ? heir.id : null };
}

/**
 * #169 — état annulable du dernier advance (cran unique). `conditions` ne
 * couvre QUE les combattants du tour terminé dont les durées vont bouger
 * (durée non nulle) : leur tableau complet AVANT décrément/expiration.
 * `turnIndex` et `combatantId` désignent le tour d'avant — le cran suit son
 * combattant lui aussi, sinon « Tour précédent » rendait le tour au mauvais
 * voisin dès qu'un monstre était tombé depuis.
 */
export interface TurnSnapshot {
  turnIndex: number;
  round: number;
  conditions: Array<{ combatantId: number; conditions: CombatantCondition[] }>;
  /** Absent des crans écrits avant la règle : le rang seul fait foi. */
  combatantId?: number | null;
}

export function parseTurnSnapshot(raw: string | null): TurnSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.turnIndex === 'number' &&
      typeof parsed.round === 'number' &&
      Array.isArray(parsed.conditions)
    ) {
      return parsed as TurnSnapshot;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Ressource le tour d'une rencontre et son cran d'annulation sur l'ordre
 * courant, écrit ce qui a bougé, et renvoie l'état résolu. `order` : l'ordre
 * déjà chargé par l'appelant quand il en a un (le détail, les routes de
 * tour) — sinon il est lu ici. `actorUserId` : posé par les lectures — une
 * réparation est alors annoncée au groupe (`combat:change`).
 */
export function settleTurn(
  drizzle: Drizzle,
  encounterId: number,
  order?: TurnOrderFields[],
  actorUserId?: number,
): { turnIndex: number; turnCombatantId: number | null; snapshot: TurnSnapshot | null } {
  const enc = drizzle
    .select({
      partyId: encountersTable.partyId,
      turnIndex: encountersTable.turnIndex,
      turnCombatantId: encountersTable.turnCombatantId,
      turnSnapshot: encountersTable.turnSnapshot,
    })
    .from(encountersTable)
    .where(eq(encountersTable.id, encounterId))
    .get() as
    | {
        partyId: number;
        turnIndex: number;
        turnCombatantId: number | null;
        turnSnapshot: string | null;
      }
    | undefined;
  if (!enc) return { turnIndex: 0, turnCombatantId: null, snapshot: null };

  const list = order ?? loadTurnOrder(drizzle, encounterId);
  const storedId = enc.turnCombatantId ?? null;
  const turn = settlePointer(list, { turnIndex: enc.turnIndex, turnCombatantId: storedId });

  const parsed = parseTurnSnapshot(enc.turnSnapshot);
  let snapshot: TurnSnapshot | null = parsed;
  let snapshotJson: string | null | undefined;
  if (parsed) {
    const back = settlePointer(list, {
      turnIndex: parsed.turnIndex,
      turnCombatantId: parsed.combatantId ?? null,
    });
    // Rendu aux routes : le cran RÉSOLU — son rang, et le combattant que
    // l'annulation va servir (l'héritier du créneau quand le tour fini a
    // quitté la rotation).
    snapshot = { ...parsed, turnIndex: back.turnIndex, combatantId: back.turnCombatantId };
    // Persisté : le rang suit, l'identité HISTORIQUE reste. Un combattant
    // tombé garde son cran — relevé, il le retrouve ; elle ne cède la place à
    // l'héritier que s'il a quitté la rencontre (retiré), ou si le cran,
    // écrit avant la règle, n'en portait pas.
    const gone = parsed.combatantId !== undefined && !list.some((c) => c.id === parsed.combatantId);
    const kept =
      parsed.combatantId === undefined || gone ? back.turnCombatantId : parsed.combatantId;
    if (back.turnIndex !== parsed.turnIndex || kept !== parsed.combatantId) {
      snapshotJson = JSON.stringify({ ...parsed, turnIndex: back.turnIndex, combatantId: kept });
    }
  }

  if (
    turn.turnIndex !== enc.turnIndex ||
    turn.turnCombatantId !== storedId ||
    snapshotJson !== undefined
  ) {
    drizzle
      .update(encountersTable)
      .set({
        turnIndex: turn.turnIndex,
        turnCombatantId: turn.turnCombatantId,
        ...(snapshotJson !== undefined ? { turnSnapshot: snapshotJson } : {}),
      })
      .where(eq(encountersTable.id, encounterId))
      .run();
    // L'écriture est faite : les écrans qui n'ont pas encore relu sont
    // prévenus. Sans acteur, silence — les écritures du domaine combat
    // émettent leur propre événement juste après.
    if (actorUserId !== undefined) {
      bus.emitChange({
        type: 'combat:change',
        partyId: enc.partyId,
        encounterId,
        action: 'turn',
        actorUserId,
      });
    }
  }
  return { turnIndex: turn.turnIndex, turnCombatantId: turn.turnCombatantId, snapshot };
}
