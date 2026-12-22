import type { Combatant, CombatOutcome } from '@table-sync/shared';

/**
 * Helpers d'affichage du combat, partagés entre l'échelle d'initiative de la
 * page Combat (outil du MD), le rail d'initiative de la fiche joueur
 * (InitiativeStrip) et l'écran de table (TableCombatScreen) : un seul dialecte
 * — visibilité des PV, état apparent des monstres masqués, pastilles de
 * couleur, compte de conditions, numérotation des groupes et ordre circulaire
 * du tour.
 */

export type CircularOrderItem = { kind: 'dent'; c: Combatant; idx: number } | { kind: 'round' };

/**
 * Un combattant appartient-il au tour courant ? Les groupes de monstres
 * jouent ensemble : toute la bande est courante en même temps.
 */
export function isCurrentTurnMember(
  combatants: Combatant[],
  turnIndex: number,
  active: boolean,
  c: Combatant,
): boolean {
  if (!active) return false;
  const cur = combatants[turnIndex];
  if (!cur) return false;
  return cur.groupId !== null ? c.groupId === cur.groupId : c.id === cur.id;
}

/**
 * Ordre circulaire : le combattant courant (son GROUPE entier) ouvre la
 * marche, les suivants dans l'ordre du tour, le filet de manche (`kind: 'round'`)
 * au point où l'ordre s'enroule — suivi des combattants déjà servis ce tour-ci
 * (ils joueront au tour suivant). Préparation/terminée : ordre d'initiative
 * tel quel.
 */
export function circularTurnOrder(
  combatants: Combatant[],
  turnIndex: number,
  active: boolean,
): CircularOrderItem[] {
  const plain = (): CircularOrderItem[] => combatants.map((c, idx) => ({ kind: 'dent', c, idx }));
  if (!active || combatants.length === 0) return plain();
  const cur = combatants[turnIndex];
  if (!cur) return plain();
  const start = combatants.findIndex((c) =>
    cur.groupId !== null ? c.groupId === cur.groupId : c.id === cur.id,
  );
  if (start < 0) return plain();
  const items: CircularOrderItem[] = [];
  for (let i = 0; i < combatants.length; i++) {
    const idx = (start + i) % combatants.length;
    items.push({ kind: 'dent', c: combatants[idx], idx });
    // Fin de l'ordre d'origine : le tour s'enroule — un filet si la suite
    // existe (des joués plus tôt ce tour-ci attendent le suivant).
    if (idx === combatants.length - 1 && i < combatants.length - 1) {
      items.push({ kind: 'round' });
    }
  }
  return items;
}

/** SQLite HP visibility: non-GM viewers get null HP/AC for combatants they don't own. */
export function hpVisible(c: Combatant): boolean {
  return c.hitPoints !== null && c.maxHitPoints !== null;
}

export function conditionsTitle(
  conditions: Combatant['conditions'],
  t: (key: string) => string,
): string {
  return conditions
    .map((c) => (c.duration == null ? c.name : `${c.name} (${c.duration} ${t('combat.tour.s')})`))
    .join(', ');
}

/**
 * Libellé traduit d'une issue de combat (« Victoire épique »…). La clé dérive
 * de la valeur partagée (COMBAT_OUTCOMES) : le choix du MD, le registre des
 * rencontres et l'écran de table disent tous le même mot.
 */
export function combatOutcomeLabel(outcome: CombatOutcome, t: (key: string) => string): string {
  return t(`combat.issue.${outcome}`);
}

/**
 * Numérotation des membres d'un groupe (« Gobelin 1 », « Gobelin 2 »…).
 * STABLE : le numéro d'un combattant est son rang d'INSERTION dans le groupe
 * (id croissant), jamais sa position dans la liste affichée — la mort
 * (sortCombatants envoie les vaincus en fin de liste) ne renumérote donc
 * jamais les survivants, et le numéro accompagne le mob toute la rencontre.
 * UN SEUL membre, pas de numéro : un « Frêne » solitaire sur son bloc de
 * stats se lit comme un PNJ posé à la main (« Milicien de Chult »), jamais
 * « Frêne 1 » — le numéro n'existe que pour DISTINGUER des frères.
 */
export function numberedCombatantLabels(combatants: Combatant[]): string[] {
  // Rang d'insertion par groupe : tri des ids UNE fois, hors ordre d'affichage.
  const rankByGroupId = new Map<number, Map<number, number>>();
  for (const c of combatants) {
    if (c.groupId === null) continue;
    let ranks = rankByGroupId.get(c.groupId);
    if (!ranks) {
      ranks = new Map<number, number>();
      rankByGroupId.set(c.groupId, ranks);
    }
    if (!ranks.has(c.id)) ranks.set(c.id, 0); // réservé, rempli ci-dessous
  }
  for (const [, ranks] of rankByGroupId) {
    const ids = [...ranks.keys()].sort((a, b) => a - b);
    ids.forEach((id, i) => ranks.set(id, i + 1));
  }
  return combatants.map((c) => {
    if (c.groupId === null) return c.name;
    const ranks = rankByGroupId.get(c.groupId);
    if (!ranks || ranks.size <= 1) return c.name; // solitaire : nom nu
    const n = ranks.get(c.id) ?? 1;
    return `${c.name} ${n}`;
  });
}

/** Numéro stable d'un membre de groupe (rang d'insertion), 1 par défaut. */
export function groupMemberNumber(combatants: Combatant[], member: Combatant): number {
  const siblings = combatants.filter((c) => c.groupId === member.groupId);
  if (siblings.length <= 1) return 1;
  return [...siblings].sort((a, b) => a.id - b.id).findIndex((c) => c.id === member.id) + 1;
}

// ---------- Apparent health (monsters, redacted views) ----------
// The tier comes from the server (stable jitter on its boundaries); the wording
// varies per monster so the field reads like a table call, not a gauge.

// Phrases indexées par palier d'état apparent — clés i18n, traduites au rendu.
const FEELING_PHRASES: string[][] = [
  [
    'combat.etat.a.l.agonie',
    'combat.etat.au.bord.de.l.effondrement',
    'combat.etat.il.tient.a.peine.debout',
  ],
  ['combat.etat.gravement.blesse', 'combat.etat.il.chancelle', 'combat.etat.couvert.de.sang'],
  ['combat.etat.blesse', 'combat.etat.touche', 'combat.etat.en.difficulte'],
  ['combat.etat.en.pleine.forme', 'combat.etat.frais.et.dispos', 'combat.etat.a.peine.egratigne'],
];
const FEELING_DOTS = ['bg-red-500', 'bg-orange-500', 'bg-yellow-500', 'bg-green-500'];

const FEELING_DOTS_LIGHT = ['bg-red-600', 'bg-orange-600', 'bg-yellow-600', 'bg-green-600'];
const FEELING_DOTS_DARK = FEELING_DOTS;

/** Stable word choice per monster + tier — no flicker between polls. */
export function feelingPhraseKey(c: Combatant): string | null {
  if (c.feeling == null) return null;
  const tier = Math.max(0, Math.min(3, Math.round(c.feeling)));
  const variants = FEELING_PHRASES[tier];
  return variants[(c.id * 7 + tier * 3) % variants.length];
}

export function feelingDot(c: Combatant): string | null {
  if (c.feeling == null) return null;
  const tier = Math.max(0, Math.min(3, Math.round(c.feeling)));
  /* Clair : les -500 Tailwind bruts tombaient à 1.8–2.7:1 sur le
     parchemin — les -600 tiennent ≥ 3.1:1. Bougie : les tokens -500 du
     thème (≥ 3.2:1 sur le cuir). */
  const ramp =
    typeof document !== 'undefined' && document.documentElement.classList.contains('ts-dark')
      ? FEELING_DOTS_DARK
      : FEELING_DOTS_LIGHT;
  return ramp[tier];
}

// ---------- Color marks ----------

/* Les pastilles de couleur portent un IDENTIFIANT stocké (cardColor en
   base) : les valeurs hex du sélecteur sont l'identité lumineuse, mais le
   RENDU vit ici — les pastels d'origine (L* 88–96) tombaient à 1.0–1.3:1
   sur le parchemin et se confondaient entre eux (audit 2026-10, ΔE00
   < 10 pour la plupart des paires). Chaque mode rend donc une version
   SATURÉE de la même teinte, ≥ 3:1 contre les surfaces réelles (page
   parch-50, dent focus parch-100, sélecteur sur raised) et séparée de
   ses voisines (ΔE00 ≥ 13 ou écart de teinte franc) :
   — clair : nuances profondes (L* 35–55), le parchemin les porte ;
   — bougie : nuances claires (L* 70–82), le cuir les porte.
   Le sélecteur rend les MÊMES valeurs (cardColorDisplay) : ce que le MD
   choisit est exactement ce que la table voit. Contrat gardé par
   scripts/test-theme-contrast.ts (paires « pastille monstre »). */
const CARD_COLORS_DARK: Record<string, string> = {
  '#fef3c7': '#fbbf24',
  '#dcfce7': '#4ade80',
  '#dbeafe': '#bfdbfe',
  '#fce7f3': '#fbcfe8',
  '#f3e8ff': '#c084fc',
  '#fed7aa': '#fdba74',
  '#fee2e2': '#ef4444',
  '#e0e7ff': '#818cf8',
};

/* Clair : version saturée profonde de la même teinte (le pastel d'origine
   ne se détache pas du parchemin). */
const CARD_COLORS_LIGHT: Record<string, string> = {
  '#fef3c7': '#92610a',
  '#dcfce7': '#15803d',
  '#dbeafe': '#2563eb',
  '#fce7f3': '#db2777',
  '#f3e8ff': '#9333ea',
  '#fed7aa': '#ea580c',
  '#fee2e2': '#b91c1c',
  '#e0e7ff': '#312e81',
};

export function cardColorDisplay(hex: string): string {
  const dark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('ts-dark');
  return (dark ? CARD_COLORS_DARK[hex] : CARD_COLORS_LIGHT[hex]) ?? hex;
}
