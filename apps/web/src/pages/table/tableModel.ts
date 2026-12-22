import type { Combatant, EncounterDetail, EncounterSummary } from '@table-sync/shared';
import {
  circularTurnOrder,
  isCurrentTurnMember,
  numberedCombatantLabels,
} from '../../combatDisplay';

export interface TableSpineSlot {
  kind: 'slot';
  key: string;
  label: string;
  count: number;
  initiative: number | null;
  type: Combatant['type'];
  cardColor: string | null;
  nameHidden: boolean;
  isCurrent: boolean;
  isNext: boolean;
  served: boolean;
  defeated: boolean;
}

export interface TableSpineRound {
  kind: 'round';
  nextRound: number;
}

export type TableSpineItem = TableSpineSlot | TableSpineRound;

export interface HeroCampEntry {
  key: string;
  combatant: Combatant;
  /** Le nom que la carte lit — les frères d'un groupe allié portent leur rang
   *  (« Milicien 1 », « Milicien 2 »), un solitaire son nom nu. */
  label: string;
  isCurrent: boolean;
  /** Il joue juste après le courant : la table le voit préparer son tour. */
  isNext: boolean;
  dying: boolean;
}

export interface AdversaryMemberEntry {
  combatant: Combatant;
  /** « Gobelin 2 » dans un groupe nommé ; le nom nu sinon. */
  label: string;
  /** Rang d'insertion dans le groupe (dès 1) — le numéro d'un membre masqué. */
  rank: number;
}

export interface AdversaryCampEntry {
  key: string;
  name: string;
  nameHidden: boolean;
  cardColor: string | null;
  initiative: number | null;
  isCurrent: boolean;
  /** Le groupe (ou le monstre) joue juste après le courant. */
  isNext: boolean;
  defeated: boolean;
  isGroup: boolean;
  members: AdversaryMemberEntry[];
}

export interface TableBoardModel {
  heroes: HeroCampEntry[];
  adversaries: AdversaryCampEntry[];
  spine: TableSpineItem[];
  /** Le créneau courant et celui qui vient ensuite — null hors de ces cas. */
  currentSlot: TableSpineSlot | null;
  nextSlot: TableSpineSlot | null;
}

/** Les paliers de densité de l'écran — voir `tableDensity`. */
export type TableDensity = 'sparse' | 'normal' | 'dense';

/**
 * Palier de densité. Un combat COURT (≤ 5 combattants, membres de groupes
 * compris) se lit plus grand : l'écran a de la place et la table est tout
 * aussi loin. Un combat dense (≥ 6 héros ou ≥ 7 monstres) resserre d'un cran
 * pour tenir sans défiler. Trois marches fermes, jamais du fluide — sur un
 * écran lu de loin, une taille se lit toujours pareil.
 */
export function tableDensity(heroes: number, monsters: number): TableDensity {
  if (heroes >= 6 || monsters >= 7) return 'dense';
  return heroes + monsters <= 5 ? 'sparse' : 'normal';
}

/** Les camps que la scène montre — un camp vide ne laisse pas un tiers blanc. */
export type TableCamps = 'both' | 'heroes' | 'foes' | 'none';

export function tableCamps(heroes: number, adversaries: number): TableCamps {
  if (heroes > 0) return adversaries > 0 ? 'both' : 'heroes';
  return adversaries > 0 ? 'foes' : 'none';
}

/**
 * Choisit la rencontre affichée par l'écran de table : UNIQUEMENT parmi les
 * les rencontres actives (une rencontre en préparation n'apparaît jamais —
 * elle trahirait l'embuscade). Priorité à celle qui a bougé en dernier (WS),
 * puis à l'affichée tant qu'elle est active (une salve de PV ne fait pas
 * sauter d'un combat à l'autre), sinon la plus récemment créée (l'API rend
 * la liste par création décroissante).
 */
export function pickTableEncounter(
  encounters: EncounterSummary[],
  lastChangedId: number | null,
  shownId: number | null = null,
): EncounterSummary | null {
  const active = encounters.filter((e) => e.status === 'active');
  if (active.length === 0) return null;
  for (const id of [lastChangedId, shownId]) {
    if (id === null) continue;
    const found = active.find((e) => e.id === id);
    if (found) return found;
  }
  return active[0];
}

/**
 * L'ordre du serveur, où chaque vaincu reprend son rang d'initiative. Le
 * serveur envoie les vaincus en FIN de liste (c'est l'ordre canonique du
 * traqueur) : un groupe à moitié tombé y serait coupé en deux, et son
 * créneau se poserait du mauvais côté du filet de manche.
 *
 * Tri STABLE sur l'initiative, puis sur les départages du serveur
 * (`sortCombatants`) : bonus d'initiative, groupe. Soit un groupe masqué à
 * 16 (bonus 2) dont un membre est tombé, et un adversaire à 16 (bonus 0) qui
 * joue après lui — le serveur range le vaincu en fin de liste, derrière cet
 * adversaire ; l'initiative seule laissait le mort du groupe après lui : la
 * rotation coupait le groupe en deux et posait un filet orphelin. Par le
 * bonus, le groupe redevient contigu. Le rang du serveur clôture le reste :
 * un vaincu y revient derrière les vivants de son groupe.
 *
 * Jamais le nom : la vue table le rédigera (« Créature inconnue »).
 */
function byInitiative(combatants: Combatant[]): Combatant[] {
  return combatants
    .map((c, rank) => ({ c, rank }))
    .sort((a, b) => {
      // Initiative non lancée : en fin.
      const ia = a.c.initiative ?? -1;
      const ib = b.c.initiative ?? -1;
      if (ia !== ib) return ib - ia;
      if (a.c.initiativeBonus !== b.c.initiativeBonus)
        return b.c.initiativeBonus - a.c.initiativeBonus;
      const ga = a.c.groupId ?? -1;
      const gb = b.c.groupId ?? -1;
      if (ga !== gb) return ga - gb;
      return a.rank - b.rank;
    })
    .map((x) => x.c);
}

/**
 * Projette une rencontre active en trois régions : les héros à gauche, la
 * colonne du tour au centre (ordre circulaire, un créneau par groupe), les
 * adversaires à droite (un bloc par groupe, membres en ordre d'insertion
 * stable). Pure et testable hors DOM.
 */
export function buildTableBoard(encounter: EncounterDetail): TableBoardModel {
  const { combatants, turnIndex, round, status } = encounter;
  const active = status === 'active';
  const labels = numberedCombatantLabels(combatants);
  const labelById = new Map<number, string>();
  combatants.forEach((c, idx) => labelById.set(c.id, labels[idx] ?? c.name));

  // ---------- 1. Colonne du tour (ordre circulaire, groupes dédupliqués) ----------
  const membersByGroup = new Map<number, Combatant[]>();
  for (const c of combatants) {
    if (c.groupId === null) continue;
    const list = membersByGroup.get(c.groupId) ?? [];
    list.push(c);
    membersByGroup.set(c.groupId, list);
  }

  // L'ordre du tour se lit À L'INITIATIVE (voir byInitiative) ; le combattant
  // courant, lui, est désigné par le serveur dans SON ordre.
  const ordered = byInitiative(combatants);
  const current = combatants[turnIndex];
  const currentAt = current ? ordered.findIndex((c) => c.id === current.id) : -1;

  const seenGroups = new Set<number>();
  let afterRound = false;
  const spine: TableSpineItem[] = [];

  for (const item of circularTurnOrder(ordered, currentAt, active)) {
    if (item.kind === 'round') {
      // L'ordre circulaire ne pose le filet qu'ENTRE deux créneaux (jamais en
      // tête : le courant ouvre la marche ; jamais en queue) — il ne peut pas
      // être orphelin.
      afterRound = true;
      spine.push({ kind: 'round', nextRound: round + 1 });
      continue;
    }
    const c = item.c;
    if (c.groupId !== null) {
      if (seenGroups.has(c.groupId)) continue;
      seenGroups.add(c.groupId);
    }
    const members = c.groupId !== null ? (membersByGroup.get(c.groupId) ?? [c]) : [c];
    const alive = members.filter((m) => !m.defeated);
    const defeated = alive.length === 0;
    spine.push({
      kind: 'slot',
      key: c.groupId !== null ? `g-${c.groupId}` : `c-${c.id}`,
      label: c.name,
      // Le compte dit ce qui tient encore debout : « Gobelin ×2 » quand
      // le troisième est tombé.
      count: c.groupId !== null ? (defeated ? 0 : alive.length) : 1,
      initiative: c.initiative,
      type: c.type,
      // La marque de couleur d'un vivant du groupe, avant celle d'un tombé.
      cardColor:
        (alive.find((m) => m.cardColor) ?? members.find((m) => m.cardColor))?.cardColor ?? null,
      nameHidden: c.nameHidden,
      isCurrent: isCurrentTurnMember(combatants, turnIndex, active, c),
      isNext: false,
      // Servi ce tour-ci : tout ce qui suit le filet — un vaincu compris, il
      // a joué puis il est tombé.
      served: afterRound,
      defeated,
    });
  }

  // Repère « Ensuite » : premier créneau vivant qui joue après le courant
  // (y compris au-delà du filet de manche quand le courant clôt le tour).
  const nextSlot = spine.find(
    (it): it is TableSpineSlot => it.kind === 'slot' && !it.isCurrent && !it.defeated,
  );
  if (nextSlot) nextSlot.isNext = true;

  const currentSlot = spine.find((it): it is TableSpineSlot => it.kind === 'slot' && it.isCurrent);
  // Le « Ensuite » des camps : la carte du créneau qui suit le courant.
  const isNextSlot = (key: string): boolean => nextSlot?.key === key;

  // ---------- 2. Camp des héros (ordre canonique serveur : init desc, vaincus en bas) ----------
  // Les ALLIÉS s'alignent chez les héros : le PNJ qui voyage avec le groupe
  // (bloc de stats renommé ou participant sans bloc) se lit comme un PJ —
  // le serveur lui sert ses PV réels (redactCombatantForView). Le repère
  // « Ensuite » lit la CLÉ DU CRÉNEAU (`g-` pour un groupe allié, comme la
  // colonne du tour) ; les frères d'un groupe portent leur rang d'insertion.
  const heroes: HeroCampEntry[] = combatants
    .filter((c) => c.type === 'player' || c.side === 'ally')
    .map((c) => ({
      key: `c-${c.id}`,
      combatant: c,
      label: labelById.get(c.id) ?? c.name,
      isCurrent: isCurrentTurnMember(combatants, turnIndex, active, c),
      isNext: isNextSlot(c.groupId !== null ? `g-${c.groupId}` : `c-${c.id}`),
      dying: !c.defeated && (c.hitPoints !== null ? c.hitPoints <= 0 : c.dying === true),
    }));

  // ---------- 3. Camp des adversaires (un bloc par groupe, membres en rang d'insertion) ----------
  const seenAdvGroups = new Set<number>();
  const adversaries: AdversaryCampEntry[] = [];
  for (const c of combatants) {
    if (c.type !== 'monster' || c.side === 'ally') continue;
    if (c.groupId !== null) {
      if (seenAdvGroups.has(c.groupId)) continue;
      seenAdvGroups.add(c.groupId);
      const rawMembers = membersByGroup.get(c.groupId) ?? [c];
      // Ordre d'insertion (id croissant) : Gobelin 1, 2, 3 ne sautent jamais
      // dans leur bloc quand l'un d'eux tombe.
      const orderedMembers = [...rawMembers].sort((a, b) => a.id - b.id);
      const defeated = orderedMembers.every((m) => m.defeated);
      const isCurrent = orderedMembers.some((m) =>
        isCurrentTurnMember(combatants, turnIndex, active, m),
      );
      const color = orderedMembers.find((m) => m.cardColor)?.cardColor ?? null;
      adversaries.push({
        key: `g-${c.groupId}`,
        name: c.name,
        nameHidden: orderedMembers.some((m) => m.nameHidden),
        cardColor: color,
        initiative: c.initiative,
        isCurrent,
        isNext: isNextSlot(`g-${c.groupId}`),
        defeated,
        isGroup: orderedMembers.length > 1,
        members: orderedMembers.map((m, i) => ({
          combatant: m,
          label: labelById.get(m.id) ?? m.name,
          rank: i + 1,
        })),
      });
    } else {
      adversaries.push({
        key: `c-${c.id}`,
        name: c.name,
        nameHidden: c.nameHidden,
        cardColor: c.cardColor,
        initiative: c.initiative,
        isCurrent: isCurrentTurnMember(combatants, turnIndex, active, c),
        isNext: isNextSlot(`c-${c.id}`),
        defeated: c.defeated,
        isGroup: false,
        members: [{ combatant: c, label: c.name, rank: 1 }],
      });
    }
  }
  // Groupes entièrement vaincus en bas de colonne (les vivants gardent leur ordre d'init).
  adversaries.sort((a, b) => Number(a.defeated) - Number(b.defeated));

  return {
    heroes,
    adversaries,
    spine,
    currentSlot: currentSlot ?? null,
    nextSlot: nextSlot ?? null,
  };
}
