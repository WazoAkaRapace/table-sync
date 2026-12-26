/**
 * Brouillon d'un monstre personnalisé — types et helpers PURS (aucun JSX) du
 * panneau `MonsterFields` : draft vierge, hydratation depuis un monstre servi,
 * validité du noyau et payload POST/PATCH (miroir du contrat API).
 */
import {
  DND_SKILLS,
  MONSTER_SAVE_KEYS,
  MONSTER_SIZE_LABELS_FR,
  MONSTER_TYPES_FR,
  savingThrowKeysOf,
} from '@table-sync/shared';
import type { MonsterAbilityKey } from '@table-sync/shared';
/** Types de dégâts SRD FR (résistances/immunités — affichage seul). */
export const DAMAGE_TYPES_FR = [
  'contondant',
  'perforant',
  'tranchant',
  'acide',
  'froid',
  'feu',
  'foudre',
  'tonnerre',
  'nécrotique',
  'radiant',
  'psychique',
  'poison',
  'force',
] as const;
export const ABILITY_KEYS = MONSTER_SAVE_KEYS;
/** Clé de caractéristique d'une compétence SRD → clef courte d'`abilities`. */
export const MONSTER_SKILL_ABILITY: Record<string, MonsterAbilityKey> = {
  strength: 'for',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'sag',
  charisma: 'cha',
};
export const SPEED_MODES = [
  { key: 'walk', label: 'monstrecustom.vitesse.marche' },
  { key: 'fly', label: 'bestiaire.vitesse.vol' },
  { key: 'swim', label: 'bestiaire.vitesse.nage' },
  { key: 'climb', label: 'bestiaire.vitesse.escalade' },
  { key: 'burrow', label: 'bestiaire.vitesse.creusement' },
] as const;
/** Ligne nom + texte libre (trait ou action). */
export interface MonsterSkillDraft {
  /** Clef stockée : label SRD en minuscules. */
  name: string;
  expert: boolean;
}
/** Label d'une compétence SRD → clef stockée (null si hors catalogue). */
export function monsterSkillKey(label: string): string | null {
  const key = label.trim().toLowerCase();
  return DND_SKILLS.some((s) => s.label.toLowerCase() === key) ? key : null;
}
export interface MonsterEntryDraft {
  name: string;
  text: string;
}
/** Brouillon de monstre — porté par le state du modal hôte. */
export interface MonsterDraft {
  nameFr: string;
  type: string;
  /** Sous-type libre, affiché entre parenthèses sur la ligne de type. */
  subtype: string;
  size: string;
  alignment: string;
  armorClass: string;
  armorDesc: string;
  hitPoints: string;
  hitDice: string;
  /** Caractéristiques maîtrisées (codes courts partagés). */
  savingThrows: MonsterAbilityKey[];
  /** Compétences maîtrisées (+ expert = maîtrise double). */
  skills: MonsterSkillDraft[];
  speed: Record<(typeof SPEED_MODES)[number]['key'], string>;
  abilities: Record<(typeof ABILITY_KEYS)[number], string>;
  challengeRating: number;
  traits: MonsterEntryDraft[];
  actions: MonsterEntryDraft[];
  legendaryActions: MonsterEntryDraft[];
  /** Nombre d'actions légendaires par tour ('' = non renseigné). */
  legendaryActionsPerTurn: string;
  /** Actions d'antre (lair actions) — section propre du bloc SRD. */
  lairActions: MonsterEntryDraft[];
  damageVulnerabilities: string[];
  damageResistances: string[];
  damageImmunities: string[];
  conditionImmunities: string[];
  senses: string;
  /** Télépathie en mètres ('' = aucune). */
  telepathy: string;
  languages: string;
}
/** Draft vierge — l'hôte le pose à chaque ouverture en création. */
export const EMPTY_MONSTER_DRAFT: MonsterDraft = {
  nameFr: '',
  type: 'Humanoïde',
  subtype: '',
  size: 'M',
  alignment: '',
  armorClass: '10',
  armorDesc: '',
  hitPoints: '10',
  hitDice: '',
  savingThrows: [],
  skills: [],
  speed: { walk: '9', fly: '', swim: '', climb: '', burrow: '' },
  abilities: { for: '10', dex: '10', con: '10', int: '10', sag: '10', cha: '10' },
  challengeRating: 0,
  traits: [],
  actions: [],
  legendaryActions: [],
  legendaryActionsPerTurn: '',
  lairActions: [],
  damageVulnerabilities: [],
  damageResistances: [],
  damageImmunities: [],
  conditionImmunities: [],
  senses: '',
  telepathy: '',
  languages: '',
};
export const HIT_DICE_RE = /^(\d{1,3})d(\d{1,2})([+-]\d{1,4})?$/;
/** Champs du noyau à corriger — clés stables, l'UI les met en mots. Le bouton
 *  d'enregistrement se grille sur eux : il doit pouvoir dire POURQUOI. */
export type MonsterDraftProblem =
  | 'name'
  | 'armorClass'
  | 'hitPoints'
  | 'hitDice'
  | 'legendaryActionsPerTurn'
  | `ability:${MonsterAbilityKey}`;
/** Tous les champs du noyau qui ne parse pas (double barrière : l'API revalide à 400). */
export function monsterDraftProblems(d: MonsterDraft): Set<MonsterDraftProblem> {
  const problems = new Set<MonsterDraftProblem>();
  if (!d.nameFr.trim()) problems.add('name');
  const ac = Number(d.armorClass);
  if (!Number.isInteger(ac) || ac < 1 || ac > 30) problems.add('armorClass');
  const hp = Number(d.hitPoints);
  if (!Number.isInteger(hp) || hp < 1) problems.add('hitPoints');
  if (d.hitDice.trim() !== '' && !HIT_DICE_RE.test(d.hitDice.trim())) problems.add('hitDice');
  const perTurn = d.legendaryActionsPerTurn.trim();
  if (perTurn !== '') {
    const n = Number(perTurn);
    if (!Number.isInteger(n) || n < 1 || n > 10) problems.add('legendaryActionsPerTurn');
  }
  for (const key of ABILITY_KEYS) {
    const v = Number(d.abilities[key]);
    if (!Number.isInteger(v) || v < 1 || v > 30) problems.add(`ability:${key}`);
  }
  return problems;
}
/** Le noyau parse-t-il ? — aucun problème. */
export function monsterDraftValid(d: MonsterDraft): boolean {
  return monsterDraftProblems(d).size === 0;
}
/** PV moyens dérivés des dés (« 10d8+20 » → 65) — chip mono, même règle que
 *  la colonne PV du bestiaire SRD. */
export function averageHp(dice: string, fallback: number): number | null {
  const m = HIT_DICE_RE.exec(dice.trim());
  if (!m) return null;
  const avg = (parseInt(m[1], 10) * (parseInt(m[2], 10) + 1)) / 2 + (m[3] ? parseInt(m[3], 10) : 0);
  return avg >= 1 ? Math.floor(avg) : fallback;
}
/** Hydrate le draft depuis un monstre servi (édition MD). */
export function monsterDraftFromMonster(m: {
  name: string;
  type: string;
  size: string;
  alignment?: string | null;
  armorClass: number;
  armorDesc?: string | null;
  hitPoints: number;
  hitDice?: string | null;
  savingThrows?: string[];
  subtype?: string | null;
  telepathy?: number | null;
  skills?: { name: string; isExpert: boolean }[];
  speed?: Record<string, number>;
  abilities: Record<string, number>;
  challengeRating: number;
  traits?: { name: string; desc: string }[];
  actions?: { name: string; desc: string }[];
  legendaryActions?: { name: string; desc: string }[];
  legendaryActionsPerTurn?: number | null;
  lairActions?: { name: string; desc: string }[];
  damageVulnerabilities?: string[] | null;
  damageResistances?: string[] | null;
  damageImmunities?: string[] | null;
  conditionImmunities?: string[] | null;
  senses?: string | null;
  languages?: string[];
}): MonsterDraft {
  const speed = { ...EMPTY_MONSTER_DRAFT.speed };
  for (const mode of SPEED_MODES) {
    const v = m.speed?.[mode.key];
    speed[mode.key] = v !== undefined && v !== null ? String(v) : '';
  }
  const abilities = { ...EMPTY_MONSTER_DRAFT.abilities };
  for (const key of ABILITY_KEYS) abilities[key] = String(m.abilities?.[key] ?? 10);
  return {
    nameFr: m.name,
    type: (MONSTER_TYPES_FR as readonly string[]).includes(m.type) ? m.type : 'Humanoïde',
    size: m.size in MONSTER_SIZE_LABELS_FR ? m.size : 'M',
    subtype: m.subtype ?? '',
    alignment: m.alignment ?? '',
    armorClass: String(m.armorClass),
    armorDesc: m.armorDesc ?? '',
    hitPoints: String(m.hitPoints),
    hitDice: m.hitDice ?? '',
    savingThrows: savingThrowKeysOf(m.savingThrows ?? []),
    skills: (m.skills ?? []).map((s) => ({
      name: monsterSkillKey(s.name) ?? s.name,
      expert: s.isExpert,
    })),
    speed,
    abilities,
    challengeRating: m.challengeRating,
    traits: (m.traits ?? []).map((e) => ({ name: e.name, text: e.desc })),
    actions: (m.actions ?? []).map((e) => ({ name: e.name, text: e.desc })),
    legendaryActions: (m.legendaryActions ?? []).map((e) => ({ name: e.name, text: e.desc })),
    legendaryActionsPerTurn:
      m.legendaryActionsPerTurn === null || m.legendaryActionsPerTurn === undefined
        ? ''
        : String(m.legendaryActionsPerTurn),
    lairActions: (m.lairActions ?? []).map((e) => ({ name: e.name, text: e.desc })),
    damageVulnerabilities: [...(m.damageVulnerabilities ?? [])],
    damageResistances: [...(m.damageResistances ?? [])],
    damageImmunities: [...(m.damageImmunities ?? [])],
    conditionImmunities: [...(m.conditionImmunities ?? [])],
    senses: m.senses ?? '',
    telepathy: m.telepathy === null || m.telepathy === undefined ? '' : String(m.telepathy),
    languages: (m.languages ?? []).join(', '),
  };
}
/** Champs prêts pour la payload POST/PATCH (miroir du contrat API). */
export function monsterDraftPayload(d: MonsterDraft) {
  const speed: Record<string, number> = {};
  for (const mode of SPEED_MODES) {
    const v = Number(d.speed[mode.key]);
    if (d.speed[mode.key].trim() !== '' && Number.isFinite(v) && v > 0) speed[mode.key] = v;
  }
  const abilities: Record<string, number> = {};
  for (const key of ABILITY_KEYS) abilities[key] = Number(d.abilities[key]);
  return {
    nameFr: d.nameFr.trim(),
    type: d.type,
    size: d.size,
    alignment: d.alignment.trim() || null,
    armorClass: Number(d.armorClass),
    armorDesc: d.armorDesc.trim() || null,
    hitPoints: Number(d.hitPoints),
    hitDice: d.hitDice.trim() || null,
    savingThrows: d.savingThrows,
    skills: d.skills.map((s) => ({ name: s.name, isExpert: s.expert })),
    subtype: d.subtype.trim() || null,
    telepathy: d.telepathy.trim() === '' ? null : Number(d.telepathy),
    speed,
    abilities,
    challengeRating: d.challengeRating,
    traits: d.traits.filter((e) => e.name.trim() && e.text.trim()),
    actions: d.actions.filter((e) => e.name.trim() && e.text.trim()),
    legendaryActions: d.legendaryActions.filter((e) => e.name.trim() && e.text.trim()),
    legendaryActionsPerTurn:
      d.legendaryActionsPerTurn.trim() === '' ? null : Number(d.legendaryActionsPerTurn),
    lairActions: d.lairActions.filter((e) => e.name.trim() && e.text.trim()),
    damageVulnerabilities: d.damageVulnerabilities,
    damageResistances: d.damageResistances,
    damageImmunities: d.damageImmunities,
    conditionImmunities: d.conditionImmunities,
    senses: d.senses.trim() || null,
    languages: d.languages,
  };
}
