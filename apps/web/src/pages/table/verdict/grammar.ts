/**
 * LA GRAMMAIRE DU VERDICT — ce que les six issues partagent, et ce qui les
 * distingue. Un seul moteur (`TableVerdict`) lit des PARTITIONS : les six
 * verdicts sont des données, la cohérence est une structure, pas une
 * attention.
 *
 * L'ÉCHELLE — celle de COMBAT_OUTCOMES, du triomphe au désastre. Le SENS du
 * geste suit la polarité (monte · posé · de côté · tombe), le POIDS suit le
 * cran (l'encre, puis un accent sur les deux bouts), et le filet qui suit le
 * mot est la PONCTUATION : dessous (affirmé), autour (le triomphe), dessus
 * (il y pend), interrompu, filant, qui referme.
 *
 * LE PLATEAU S'EN VA, et le mot a l'écran entier pour apparaître et voyager.
 * Deux axes le disent. Le DÉPART : en fondu d'une pièce, ou rangée après
 * rangée dans un sens — ce qui a gagné se soulève, ce qui a cédé se pose. La
 * TOILE : la matière de ce départ — l'encre de chaque rangée devient des
 * lueurs, qui montent pour le triomphe (`gold-updraft`) et tombent en
 * refroidissant pour un échec (`ember-fall`, puis `ink-fall`) ; ou rien.
 *
 * LES MATÉRIAUX sont ceux de la couverture, et eux seuls : balayage d'encre
 * (`ts-ink`), double règle (`ts-rule`), anneau de braise (`ts-draw`), éclat.
 * Le sang se retire avec le dernier tour et n'entre jamais dans un verdict ;
 * l'or n'entre que pour le seul triomphe. Les courbes aussi : le prologue
 * parle celle de la maison (le combat), le mot celles du splash (la
 * couverture) — le verdict est leur poignée de main.
 *
 * LES TEMPS (SPINE) sont les mêmes pour les six, lus comme la chronologie du
 * splash : seuls le temps du verdict (par cran) et la partition changent.
 */

import type { CombatOutcome } from '@table-sync/shared';
import type { CSSProperties } from 'react';

/** Où l'issue se situe sur la gamme — le sens du geste. */
export type Polarity = 'win' | 'stop' | 'flee' | 'loss';
/** Le poids de l'issue — l'encre, puis l'accent sur les deux bouts. */
export type Grade = 'extreme' | 'plain' | 'quiet';
/** Le filet qui ponctue le mot. */
export type Punctuation = 'under' | 'ring' | 'over' | 'broken' | 'trail' | 'close';
/** Comment le plateau s'en va : en fondu d'une pièce, rangée après rangée
 *  dans un sens — la lumière monte, ou elle tombe —, ou d'un seul glissement
 *  de côté, sans vague. */
export type Departure = 'fade' | 'up' | 'down' | 'side';
/** Ce que le plateau devient en s'en allant (`cloth.ts`) : rien — il se
 *  soulève et s'efface —, l'or qui monte (le triomphe), ou la braise qui
 *  tombe (la défaite) — jusqu'à l'encre (le désastre). */
export type Cloth = 'none' | 'gold-updraft' | 'ember-fall' | 'ink-fall';

/** La partition d'une issue. */
export interface Score {
  polarity: Polarity;
  grade: Grade;
  punctuation: Punctuation;
  departure: Departure;
  cloth: Cloth;
}

/**
 * Combien de lueurs le plateau rend à sa toile — rien sans toile. Le
 * triomphe et la défaite rendent pareil, le désastre pleut plus fort.
 */
const CLOTH_BUDGET: Record<Cloth, number> = {
  none: 0,
  'gold-updraft': 170,
  'ember-fall': 170,
  'ink-fall': 260,
};

/** Combien de lueurs le plateau rend à cette toile — rien, sans toile. */
export function clothBudget(cloth: Cloth): number {
  return CLOTH_BUDGET[cloth];
}

/** Les temps du verdict, en millisecondes — les mêmes pour les six. */
export const SPINE = {
  /** Le nom de qui jouait se retire, le sang des cartes aussi : le temps d'une teinte de l'écran. */
  withdraw: 450,
  /** Le plateau se dissout : rangée après rangée, dans le sens de son départ. */
  dissolveAt: 300,
  dissolveRow: 520,
  /** La vague : chaque colonne étale ses rangées sur la même fenêtre — les
   *  camps finissent ensemble, un combat dense ne prend pas plus de temps.
   *  Un écart trop grand (une colonne d'une rangée) se replie. */
  dissolveWindow: 550,
  dissolveMaxGap: 220,
  /** Le mot : le balayage d'encre de la couverture. */
  wordAt: 550,
  word: 650,
  /** La ponctuation suit le mot ; l'accent (l'anneau) se trace après elle. */
  ruleAt: 1000,
  rule: 500,
  accentAt: 1250,
  accent: 550,
  /** La ligne serif se pose en dernier. */
  asideAt: 1250,
  aside: 350,
  /** Qui referme : la phrase posée, son filet la referme — il se trace APRÈS
   *  elle, sous elle. */
  closeAt: 1400,
  /** Le temps de LECTURE, par cran — compté depuis que la phrase est posée
   *  (`composedAt`), pas depuis son premier geste : la table doit avoir le
   *  temps de la lire, au fond comme au premier rang. Seuls les deux bouts
   *  s'attardent. */
  reading: { extreme: 2200, plain: 1800, quiet: 1500 } satisfies Record<Grade, number>,
  /** La clôture : le retrait du splash de boot (fondu + flou), puis la couverture se repose. */
  close: 600,
  /** Un combat qui reprend l'écran referme le verdict vite. */
  cut: 350,
  /** Le pont : un combat terminé SANS issue — la page s'estompe, puis la couverture. */
  bridge: 1100,
} as const;

/**
 * Les temps de la grammaire, lus par le stylesheet : l'écran les pose sur sa
 * racine, le CSS n'en recopie aucun — une seule source.
 */
export const SPINE_CSS: CSSProperties = {
  '--spine-withdraw': `${SPINE.withdraw}ms`,
  '--spine-word-at': `${SPINE.wordAt}ms`,
  '--spine-word': `${SPINE.word}ms`,
  '--spine-rule-at': `${SPINE.ruleAt}ms`,
  '--spine-rule': `${SPINE.rule}ms`,
  '--spine-accent-at': `${SPINE.accentAt}ms`,
  '--spine-accent': `${SPINE.accent}ms`,
  '--spine-aside-at': `${SPINE.asideAt}ms`,
  '--spine-aside': `${SPINE.aside}ms`,
  '--spine-close-at': `${SPINE.closeAt}ms`,
} as CSSProperties;

/** L'instant où la phrase est POSÉE : le mot, son filet, sa ligne — et
 *  l'anneau quand il y en a un, le filet quand il referme. Le temps de
 *  lecture court depuis ici. */
export function composedAt(score: Score): number {
  if (score.punctuation === 'ring') return SPINE.accentAt + SPINE.accent;
  if (score.punctuation === 'close') return SPINE.closeAt + SPINE.rule;
  return SPINE.asideAt + SPINE.aside;
}

/**
 * Combien de temps le verdict tient l'écran avant de se refermer. Le temps
 * de lecture court depuis la phrase POSÉE — et sous motion réduite la phrase
 * est écrite d'une pièce : elle est posée dès l'origine, le délai de
 * composition n'existe pas. Sans issue (le pont), la page s'estompe et rend
 * la couverture.
 */
export function verdictHold(score: Score | null, reduced: boolean): number {
  if (!score) return SPINE.bridge;
  return (reduced ? 0 : composedAt(score)) + SPINE.reading[score.grade];
}

/**
 * Les six partitions, dans l'ordre de la gamme — du triomphe au désastre. Deux
 * axes les lisent en facing : le sens (monter · se poser · glisser · tomber)
 * et le poids (l'accent sur les deux bouts) ; la toile suit le sens — l'or ne
 * monte que pour le triomphe, la braise ne tombe que pour les défaites — et
 * le sang n'y entre jamais.
 */
export const VERDICT_SCORES: Record<CombatOutcome, Score> = {
  // Le triomphe : le plateau se dissout du bas vers le haut en un souffle
  // d'or qui monte, le mot monte à sa place, un anneau de braise se trace
  // autour et se referme en haut, un éclat le traverse.
  epic_win: {
    polarity: 'win',
    grade: 'extreme',
    punctuation: 'ring',
    departure: 'up',
    cloth: 'gold-updraft',
  },
  // La victoire : la même montée, sans l'or — le plateau se soulève et
  // s'efface, le mot monte, la double règle l'affirme. Rien d'autre : la
  // table a gagné, elle le lit d'un regard.
  win: {
    polarity: 'win',
    grade: 'plain',
    punctuation: 'under',
    departure: 'up',
    cloth: 'none',
  },
  // Sans suite : rien ne monte ni ne tombe. Le plateau s'estompe sur place,
  // le mot se pose d'un trait, et le filet part des deux bords SANS se
  // rejoindre — deux camps qui ne se joignent pas. Le temps le plus court.
  stop: {
    polarity: 'stop',
    grade: 'quiet',
    punctuation: 'broken',
    departure: 'fade',
    cloth: 'none',
  },
  // La fuite : tout glisse d'un même côté. Le plateau file à gauche — la
  // colonne des héros la première, deux fois plus loin : c'est elle qui
  // court —, le mot arrive de la droite et gagne sa place, et le filet part
  // après lui pour s'éteindre à droite : la traîne de ce qui s'en va.
  flee: {
    polarity: 'flee',
    grade: 'plain',
    punctuation: 'trail',
    departure: 'side',
    cloth: 'none',
  },
  // La défaite : le miroir de la victoire. Le plateau se dissout de HAUT en
  // bas — les têtes d'abord — en braises qui tombent et refroidissent, le
  // mot TOMBE à sa place, et le filet pend au-dessus de lui : il y pend.
  loss: {
    polarity: 'loss',
    grade: 'plain',
    punctuation: 'over',
    departure: 'down',
    cloth: 'ember-fall',
  },
  // Le désastre : le miroir du triomphe, à l'autre bout de la gamme. Le mot
  // TOMBE de plus haut et pose plus lourd, le plateau se dissout de haut en
  // bas en une pluie qui refroidit jusqu'à l'encre, et la phrase se referme
  // sur un filet À L'ENCRE, sous elle — le désastre laisse une marque. Le
  // temps s'attarde, comme pour un triomphe.
  terrible_loss: {
    polarity: 'loss',
    grade: 'extreme',
    punctuation: 'close',
    departure: 'down',
    cloth: 'ink-fall',
  },
};
