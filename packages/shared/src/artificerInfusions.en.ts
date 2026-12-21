/**
 * English names and summaries of the artificer infusions — hand-written
 * (artificerInfusions.ts is summed up from AideDD's Artificer page, which has
 * no 5e.tools counterpart in the i18n pipeline: nothing to generate from).
 * Same shape as CLASS_FEATURES_EN / WARLOCK_INVOCATIONS_EN: keyed by catalog
 * id, loaded lazily by the sheet when the UI runs in English.
 */
import type { ArtificerInfusion } from './artificerInfusions.ts';

type LocalizedInfusion = Pick<ArtificerInfusion, 'name' | 'description'>;

export const ARTIFICER_INFUSIONS_EN: Record<string, LocalizedInfusion> = {
  'artificier-imp-arme-amelioree': {
    name: 'Enhanced Weapon',
    description:
      'Item: a simple or martial weapon. This magic weapon grants a +1 bonus to attack and damage rolls made with it; the bonus rises to +2 when you reach 10th level in this class.',
  },
  'artificier-imp-arme-boomerang': {
    name: 'Returning Weapon',
    description:
      'Item: a simple or martial weapon with the thrown property. This magic weapon grants a +1 bonus to attack and damage rolls made with it, and it returns to the wielder’s hand immediately after it is used to make a ranged attack.',
  },
  'artificier-imp-arme-radiante': {
    name: 'Radiant Weapon',
    description:
      'Item: a simple or martial weapon (requires attunement). This magic weapon grants a +1 bonus to attack and damage rolls made with it. As a bonus action, the wielder can make the weapon shed bright light in a 30-foot radius (dim light 30 feet beyond) or extinguish it. The weapon has 4 charges: as a reaction immediately after being hit by an attack, the wielder can expend 1 charge to attempt to blind the attacker: the attacker must succeed on a Constitution saving throw against your spell save DC or be blinded until the end of its next turn. It regains 1d4 expended charges daily at dawn.',
  },
  'artificier-imp-armure-resistante': {
    name: 'Resistant Armor',
    description:
      'Item: a suit of armor (requires attunement). While wearing this armor, a creature has resistance to one of the following damage types, chosen when the armor is infused: acid, cold, fire, force, lightning, necrotic, poison, psychic, radiant, or thunder.',
  },
  'artificier-imp-bottes-du-sentier-sinueux': {
    name: 'Boots of the Winding Path',
    description:
      'Item: a pair of boots (requires attunement). While wearing these boots, a creature can use a bonus action to teleport up to 15 feet to an unoccupied space it can see and that it occupied at some point earlier during its turn.',
  },
  'artificier-imp-bouclier-repulsif': {
    name: 'Repulsion Shield',
    description:
      'Item: a shield (requires attunement). A creature holding this shield gains a +1 bonus to AC. The shield has 4 charges: while holding it, the wielder can use a reaction immediately after being hit by a melee attack to expend 1 charge and push the attacker up to 15 feet away. The shield regains 1d4 expended charges daily at dawn.',
  },
  'artificier-imp-defense-amelioree': {
    name: 'Enhanced Defense',
    description:
      'Item: a suit of armor or a shield. A creature gains a +1 bonus to AC while wearing (armor) or wielding (shield) the infused item. The bonus rises to +2 when you reach 10th level in this class.',
  },
  'artificier-imp-focaliseur-arcanique-ameliore': {
    name: 'Enhanced Arcane Focus',
    description:
      'Item: a wand, rod, or staff (requires attunement). While holding this item, a creature gains a +1 bonus to spell attack rolls and ignores half cover with spell attacks. The bonus rises to +2 when you reach 10th level in this class.',
  },
  'artificier-imp-replique-d-objet-magique': {
    name: 'Replicate Magic Item',
    description:
      'Using this infusion, you replicate a particular magic item. You can learn this infusion multiple times, each time choosing a different magic item from the tables of the feature (common and uncommon magic items; some entries require a minimum artificer level of 6, 10, or 14).',
  },
  'artificier-imp-serviteur-homoncule': {
    name: 'Homunculus Servant',
    description:
      'Item: a gem or crystal worth at least 100 gp. A homunculus (Tiny construct, AC 13, HP {{homunculus_hp}}, speed 20 ft., fly 30 ft.) serves you and acts on your order (bonus action) right after your turn. The mending spell restores 2d6 hit points to it.',
  },
};
