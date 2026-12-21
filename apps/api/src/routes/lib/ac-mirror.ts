/**
 * Miroir de CA fiche → traqueur (déplacement pur depuis
 * routes/character-spell-effects.ts, phase « Artificier ») : les voies qui
 * changent une entrée de la CA d'un personnage (effet de sort posé/levé,
 * équipement, imprégnation d'artificier…) resynchronisent la CA de ses
 * combatants sans importer un fichier routes — R4 (check-modularity).
 *
 * Le fichier d'origine ré-exporte les trois fonctions : les importateurs
 * hérités (combat, inventaire, repos…) ne changent pas.
 */

import { and, eq, isNull, ne } from 'drizzle-orm';
import { abilityModifier, computeAC } from '@table-sync/shared';
import { getDrizzle } from '../../db/drizzle.ts';
import { characterSpellEffects, combatants, encounters } from '../../db/schema.ts';
import { bus } from '../../sync/bus.ts';
import { getCharacterById } from './access.ts';
import { equippedAcRows } from './conditions.ts';

/**
 * Effets CA actifs du personnage → forme consommée par computeAC (miroir
 * traqueur). v2 : un effet « Autre » (target_label rempli) vit sur la fiche
 * du LANCEUR pour ses chips mais ne touche PAS sa CA — filtré ici.
 */
export function activeAcEffectsOf(
  characterId: number,
): Array<{ effectKind: string; acValue: number }> {
  return getDrizzle()
    .select({
      effectKind: characterSpellEffects.effectKind,
      acValue: characterSpellEffects.acValue,
    })
    .from(characterSpellEffects)
    .where(
      and(
        eq(characterSpellEffects.characterId, characterId),
        isNull(characterSpellEffects.targetLabel),
        eq(characterSpellEffects.active, 1),
      ),
    )
    .all() as any[];
}

/**
 * CA effective du personnage TELLE QUE PORTÉE PAR UN COMBATTANT : équipement
 * + effets de sort actifs, l'override manuel GAGNE (même règle qu'à l'ajout
 * du combatant — combat.ts). Relu à chaque appel : les lignes d'effet et la
 * fiche viennent d'être écrites par l'appelant, la relecture les voit.
 */
export function trackerAcOf(char: any): number {
  const invRows = equippedAcRows(char.id);
  const acResult = computeAC(
    invRows.map((r: any) => ({
      item: {
        category: r.category,
        acBase: r.ac_base,
        strMin: r.str_min,
        nameFr: r.name_fr,
        name: r.name,
        baseArmor: r.base_armor,
        armorFamily: r.armor_family,
        magicBonus: r.magic_bonus,
      },
      equipped: !!r.equipped,
    })),
    abilityModifier(char.dexterity ?? 10),
    char.fighting_style === 'defense',
    {
      constitution: char.constitution,
      wisdom: char.wisdom,
      characterClass: char.character_class,
    },
    'fr',
    activeAcEffectsOf(char.id),
  );
  return char.armor_class_override ?? acResult.ac;
}

/**
 * Fiche → traqueur : resynchronise la CA des combatants du personnage dans
 * les rencontres non terminées. Appelé par TOUTE écriture qui change une
 * entrée de la CA (effet posé/levé, rupture de concentration — y compris
 * depuis le traqueur, override manuel, DEX, équipement, objet imprégné).
 * Idempotent : ni écriture ni événement si la CA calculée égale celle des
 * lignes. En forme sauvage, les miroirs wild shape possèdent la CA du
 * combatant — on n'y touche pas. `emit: false` quand la route appelante émet
 * déjà son combat:change chirurgical (PATCH combatant, qui porte
 * l'encounterId).
 */
export function mirrorAcToCombatants(
  charId: number,
  actorUserId: number,
  options: { emit?: boolean | 'per-encounter' } = {},
): void {
  const drizzle = getDrizzle();
  const char = getCharacterById(drizzle, charId);
  if (!char || char.wild_shape_slug) return;
  const rows = drizzle
    .select({
      id: combatants.id,
      armor_class: combatants.armorClass,
      encounter_id: encounters.id,
    })
    .from(combatants)
    .innerJoin(encounters, eq(combatants.encounterId, encounters.id))
    .where(
      and(
        eq(combatants.characterId, charId),
        eq(combatants.type, 'player'),
        ne(encounters.status, 'ended'),
      ),
    )
    .all() as any[];
  if (rows.length === 0) return;
  const ac = trackerAcOf(char);
  let changed = false;
  const affectedEncounterIds = new Set<number>();
  for (const row of rows) {
    if (row.armor_class === ac) continue;
    drizzle.update(combatants).set({ armorClass: ac }).where(eq(combatants.id, row.id)).run();
    changed = true;
    affectedEncounterIds.add(row.encounter_id);
  }
  if (!changed) return;
  if (options.emit === 'per-encounter') {
    // Une émission CHIRURGICALE par rencontre affectée (CodeRabbit #281 :
    // le porteur peut combattre dans PLUSIEURS rencontres — l'émission
    // unique de la route appelante ne couvre que la sienne).
    for (const encounterId of affectedEncounterIds) {
      bus.emitChange({
        type: 'combat:change',
        partyId: char.party_id,
        encounterId,
        action: 'ac',
        actorUserId,
      });
    }
  } else if (options.emit !== false) {
    bus.emitChange({ type: 'combat:change', partyId: char.party_id, action: 'ac', actorUserId });
  }
}
