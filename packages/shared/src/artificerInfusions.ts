/**
 * Catalogue des imprégnations d'artificier — français.
 *
 * Source de vérité : la page AideDD de l'Artificier (section « Imprégnations
 * d'artificier », vérifiée 2026-12-21 — édition Eberron / Unearthed Arcana,
 * celle du catalogue de classe). Noms et résumés reprennent son wording.
 *
 * Même régime que les manifestations occultes (warlockInvocations.ts) : des
 * OPTIONS avec prérequis, pas des lignes de table de classe. La sélection
 * persiste comme lignes `character_features` avec `catalog_id` = id
 * d'imprégnation (préfixe artificier-imp-). Aucune imprégnation ne porte de
 * compteur : les objets imprégnés se suivent sur les OBJETS eux-mêmes — y
 * compris ceux qu'une imprégnation SANS cible d'inventaire crée (Réplique
 * d'objet magique, Serviteur homoncule, Bottes du sentier sinueux) : le
 * joueur nomme l'objet créé, le nom vit sur la ligne de trait connue et vaut
 * pose (`character_features.infused_object`, même plafond que les autres).
 *
 * Effet moteur (`effect`) : une imprégnation à cible s'applique à un objet de
 * l'inventaire — l'API en crée la version magique imprégnée (nom « +1 », bonus
 * magique), que la fiche calcule ensuite comme tout objet magique (armes, CA,
 * attaque avec un sort). Le bonus +1 passe à +2 au niveau 10 d'artificier.
 */

/** Objet recevant l'imprégnation — l'éligibilité se juge sur l'objet d'inventaire.
 *  `'armor'` : une armure OU un bouclier (Défense améliorée) ; `'body-armor'`
 *  et `'shield'` : l'un sans l'autre (Armure résistante, Bouclier répulsif). */
export type ArtificerInfusionTarget = 'weapon' | 'armor' | 'body-armor' | 'shield' | 'arcane-focus';

export interface ArtificerInfusionEffect {
  /** Bonus chiffré posé sur l'objet : 'weapon' (+attaque/dégâts), 'armor' (+CA),
   *  'spell-attack' (+1 aux jets d'attaque avec un sort pour le porteur). */
  bonus?: 'weapon' | 'armor' | 'spell-attack';
  /** Le bonus passe de +1 à +2 au niveau 10 d'artificier. */
  scalesAt10?: boolean;
  /** Uniques armes avec la propriété lancer (Arme boomerang). */
  thrownOnly?: boolean;
  /** Compagnon mécanique (aucun objet d'inventaire). */
  companion?: 'homunculus';
  /** Reproduit un objet magique — apprenable une fois par objet reproduit. */
  replicate?: boolean;
}

export interface ArtificerInfusion {
  /** id stable : artificier-imp-<slug>, stocké dans character_features.catalog_id. */
  id: string;
  /** Nom officiel AideDD. */
  name: string;
  /** 1-2 phrases, wording AideDD (placeholders {{...}} si pertinent). */
  description: string;
  /** Prérequis de niveau D'ARTIFICIER (absent = accessible dès le niveau 2). */
  prereqLevel?: number;
  /** Objet imprégnable ; absent = pas un objet d'inventaire (compagnon, reproduction). */
  target?: ArtificerInfusionTarget;
  /** L'objet imprégné nécessite un lien (attunement). */
  attunement?: boolean;
  /** Apprenable plusieurs fois (une fois par objet magique reproduit). */
  repeatable?: boolean;
  /** Effet moteur branché ; absent = texte sans effet chiffré. */
  effect?: ArtificerInfusionEffect;
}

/** Les dix imprégnations de la page AideDD (ordre alphabétique du nom FR). */
export const ARTIFICER_INFUSIONS: ArtificerInfusion[] = [
  {
    id: 'artificier-imp-arme-amelioree',
    name: 'Arme améliorée',
    description:
      'Objet : une arme courante ou de guerre. +1 aux jets d’attaque et de dégâts effectués avec cette arme magique ; +2 lorsque vous atteignez le niveau 10 dans cette classe.',
    target: 'weapon',
    effect: { bonus: 'weapon', scalesAt10: true },
  },
  {
    id: 'artificier-imp-arme-boomerang',
    name: 'Arme boomerang',
    description:
      'Objet : une arme courante ou de guerre avec la propriété lancer. +1 aux jets d’attaque et de dégâts effectués avec cette arme magique, qui retourne dans la main de son porteur immédiatement après une attaque à distance.',
    target: 'weapon',
    effect: { bonus: 'weapon', thrownOnly: true },
  },
  {
    id: 'artificier-imp-arme-radiante',
    name: 'Arme radiante',
    prereqLevel: 6,
    attunement: true,
    description:
      'Objet : une arme courante ou de guerre (nécessite un lien). +1 aux jets d’attaque et de dégâts avec cette arme magique. En action bonus, le porteur allume ou éteint une lumière vive dans un rayon de 9 m (faible 9 m au-delà). 4 charges : en réaction après avoir été touché par une attaque, le porteur dépense 1 charge pour aveugler l’attaquant jusqu’à la fin de son prochain tour, sauf si l’attaquant réussit un jet de sauvegarde de Constitution contre le DD de sauvegarde de sort du porteur. L’arme récupère 1d4 charges dépensées chaque jour à l’aube.',
    target: 'weapon',
    effect: { bonus: 'weapon' },
  },
  {
    id: 'artificier-imp-armure-resistante',
    name: 'Armure résistante',
    prereqLevel: 6,
    attunement: true,
    description:
      'Objet : une armure, sans les boucliers (nécessite un lien). Le porteur obtient la résistance à un type de dégâts choisi au moment de l’imprégnation : acide, feu, force, foudre, froid, nécrotique, poison, psychique, radiant ou tonnerre.',
    target: 'body-armor',
  },
  {
    id: 'artificier-imp-bottes-du-sentier-sinueux',
    name: 'Bottes du sentier sinueux',
    prereqLevel: 6,
    attunement: true,
    description:
      'Objet : une paire de bottes (nécessite un lien). En action bonus, le porteur se téléporte jusqu’à 4,50 m dans un espace inoccupé qu’il peut voir et qu’il a occupé plus tôt dans le tour en cours.',
  },
  {
    id: 'artificier-imp-bouclier-repulsif',
    name: 'Bouclier répulsif',
    prereqLevel: 6,
    attunement: true,
    description:
      'Objet : un bouclier (nécessite un lien). Le porteur gagne +1 à la CA. 4 charges : en réaction après avoir été touché par une attaque au corps à corps, il dépense 1 charge pour repousser l’attaquant jusqu’à 4,50 m. Le bouclier récupère 1d4 charges dépensées chaque jour à l’aube.',
    target: 'shield',
    effect: { bonus: 'armor' },
  },
  {
    id: 'artificier-imp-defense-amelioree',
    name: 'Défense améliorée',
    description:
      'Objet : une armure ou un bouclier. Le porteur reçoit un bonus de +1 à la CA ; +2 lorsque vous atteignez le niveau 10 dans cette classe.',
    target: 'armor',
    effect: { bonus: 'armor', scalesAt10: true },
  },
  {
    id: 'artificier-imp-focaliseur-arcanique-ameliore',
    name: 'Focaliseur arcanique amélioré',
    attunement: true,
    description:
      'Objet : une baguette, un bâton ou un sceptre (nécessite un lien). Le porteur gagne +1 aux jets d’attaque avec un sort et ignore les abris partiels sur ces attaques ; +2 lorsque vous atteignez le niveau 10 dans cette classe.',
    target: 'arcane-focus',
    effect: { bonus: 'spell-attack', scalesAt10: true },
  },
  {
    id: 'artificier-imp-replique-d-objet-magique',
    name: 'Réplique d’objet magique',
    repeatable: true,
    description:
      'Reproduisez un objet magique précis parmi les tables de la capacité (objets magiques communs et peu communs ; certaines entrées exigent un niveau d’artificier minimum de 6, 10 ou 14). Apprenable plusieurs fois : une fois par objet reproduit.',
    effect: { replicate: true },
  },
  {
    id: 'artificier-imp-serviteur-homoncule',
    name: 'Serviteur homoncule',
    description:
      'Objet : une gemme ou un cristal d’une valeur d’au moins 100 po. Un homoncule (artificiel de taille TP, CA 13, PV {{homunculus_hp}}, vitesse 6 m et vol 9 m) vous sert et agit après votre tour sur ordre (action bonus). Réparation lui rend 2d6 PV.',
    effect: { companion: 'homunculus' },
  },
];

/** Retrouve une imprégnation par identifiant de catalogue. */
export function findArtificerInfusion(id: string): ArtificerInfusion | null {
  return ARTIFICER_INFUSIONS.find((i) => i.id === id) ?? null;
}

const INFUSION_IDS: ReadonlySet<string> = new Set(ARTIFICER_INFUSIONS.map((i) => i.id));

export function isArtificerInfusionId(id: string | null | undefined): id is string {
  return !!id && INFUSION_IDS.has(id);
}

/** Imprégnations connues (table de l'artificier) : 4 au niveau 2, puis 6/8/10/12 aux niveaux 6/10/14/18. */
export function artificerInfusionsKnown(artificerLevel: number): number {
  if (artificerLevel >= 18) return 12;
  if (artificerLevel >= 14) return 10;
  if (artificerLevel >= 10) return 8;
  if (artificerLevel >= 6) return 6;
  if (artificerLevel >= 2) return 4;
  return 0;
}

/** Objets imprégnés simultanément : 2 au niveau 2, puis 3/4/5/6 aux niveaux 6/10/14/18. */
export function artificerInfusedItems(artificerLevel: number): number {
  if (artificerLevel >= 18) return 6;
  if (artificerLevel >= 14) return 5;
  if (artificerLevel >= 10) return 4;
  if (artificerLevel >= 6) return 3;
  if (artificerLevel >= 2) return 2;
  return 0;
}

/** Porteur d'un objet imprégné — une ligne d'inventaire par exemplaire. */
export interface ArtificerInfusionHolder {
  inventoryId: number;
  characterId: number;
  characterName: string;
  quantity: number;
  equipped: boolean;
  locationId: number | null;
  locationName: string | null;
}

/** Objet imprégné par un artificier : la version magique d'un objet ordinaire. */
export interface ArtificerInfusedObject {
  itemId: number;
  /** Nom anglais (colonne `name`) et français — l'UI localise. */
  name: string;
  nameFr: string | null;
  infusionId: string;
  magicBonus: number;
  baseItemId: number | null;
  /** Porteurs (vide = objet sorti de tout inventaire). */
  holders: ArtificerInfusionHolder[];
}

/** Réponse de GET /characters/:id/infusions. */
export interface ArtificerInfusionState {
  artificierLevel: number;
  knownMax: number;
  infusedMax: number;
  known: string[];
  /** Objets imprégnés : la version magique d'un objet ordinaire. */
  objects: ArtificerInfusedObject[];
  /** Objets créés par une imprégnation sans cible d'inventaire. */
  created: ArtificerCreatedObject[];
}

/** Objet CRÉÉ par une imprégnation sans cible d'inventaire — le nom que le
 *  joueur lui a donné en posant l'imprégnation. Chaque exemplaire appris a le
 *  sien (Réplique d'objet magique se pose une fois par objet reproduit). */
export interface ArtificerCreatedObject {
  /** La ligne de trait (`character_features`) qui connaît l'imprégnation posée. */
  featureId: number;
  infusionId: string;
  object: string;
}

/** Bonus (+1, +2 dès le niveau 10 d'artificier) d'une imprégnation à bonus chiffré ; 0 sans bonus. */
export function infusionBonusAt(
  effect: ArtificerInfusionEffect | undefined,
  artificerLevel: number,
): number {
  if (!effect?.bonus) return 0;
  return effect.scalesAt10 && artificerLevel >= 10 ? 2 : 1;
}

/** Raison pour laquelle un objet ne peut pas recevoir l'imprégnation. */
export type ArtificerInfusionProblem =
  | 'already-infused'
  | 'magical'
  | 'not-weapon'
  | 'not-thrown'
  | 'not-armor'
  | 'not-body-armor'
  | 'not-shield'
  | 'not-focus';

/** Objet d'inventaire tel que l'éligibilité le lit — l'API (ligne brute) et la fiche (Item). */
export interface InfusableItem {
  category: string;
  name: string | null;
  nameFr?: string | null;
  srdIndex?: string | null;
  magicBonus?: number | null;
  rarity?: string | null;
  infusionId?: string | null;
  armorFamily?: string | null;
  properties?: string[];
}

/** Un bouclier : famille explicite (objets custom) ou nom (objets du catalogue). */
const isShield = (item: InfusableItem): boolean =>
  item.armorFamily === 'shield' ||
  /bouclier|shield/i.test(`${item.name ?? ''} ${item.nameFr ?? ''}`);

/** Focaliseurs arcaniques improvisés hors SRD (objets custom « Baguette de… »). */
const FOCUS_NAME = /^(baguette|bâton|bâtonnet|sceptre|wand|rod|staff)\b/i;
const FOCUS_SRD = new Set(['wand', 'rod', 'staff']);

/**
 * Un objet peut-il recevoir cette imprégnation ? Règle RAW : un objet NON
 * MAGIQUE, jamais deux imprégnations, de la famille de la cible (arme — avec
 * la propriété lancer pour Arme boomerang —, armure ou bouclier, armure sans
 * bouclier, bouclier seul, baguette, bâton ou sceptre). Renvoie la raison du refus, null si l'objet convient —
 * API (message 400) et fiche (ligne grisée) lisent la MÊME règle.
 */
export function infusionTargetProblem(
  infusion: Pick<ArtificerInfusion, 'target' | 'effect'>,
  item: InfusableItem,
): ArtificerInfusionProblem | null {
  if (item.infusionId) return 'already-infused';
  if ((item.magicBonus ?? 0) !== 0 || (!!item.rarity && item.rarity !== 'none')) return 'magical';
  const properties = item.properties ?? [];
  switch (infusion.target) {
    case 'weapon':
      if (item.category !== 'weapon') return 'not-weapon';
      if (infusion.effect?.thrownOnly && !properties.includes('thrown')) return 'not-thrown';
      return null;
    case 'armor':
      return item.category === 'armor' ? null : 'not-armor';
    case 'body-armor':
      return item.category === 'armor' && !isShield(item) ? null : 'not-body-armor';
    case 'shield':
      return item.category === 'armor' && isShield(item) ? null : 'not-shield';
    case 'arcane-focus':
      return FOCUS_SRD.has(item.srdIndex ?? '') ||
        FOCUS_NAME.test(item.name ?? '') ||
        FOCUS_NAME.test(item.nameFr ?? '')
        ? null
        : 'not-focus';
    default:
      return null;
  }
}
