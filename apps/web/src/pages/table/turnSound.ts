/**
 * Les sons de l'écran de table — le carillon du tour d'un joueur, les motifs
 * du verdict.
 *
 * Un signal sonore pour la table : « aux joueurs de jouer ». Tout est
 * synthétisé à la volée (Web Audio) — aucun fichier audio à livrer, donc rien
 * à licencier dans un dépôt public MIT. Le CHOIX du son (joueur vs monstre,
 * l'issue du combat) est fait par l'écran, qui connaît le type du combattant
 * courant et l'issue prononcée ; les timbres, eux, vivent dans `voice.ts` :
 * ce module dit QUELLES notes jouent, et quand.
 *
 * Politique autoplay : un contexte naît au premier appel (ou au premier geste
 * via primeAudioOnGesture). Sur une tablette laissée sans interaction, le
 * navigateur peut garder le contexte suspendu — pire cas, silence jusqu'au
 * premier tap, jamais un plantage.
 */

import type { CombatOutcome } from '@table-sync/shared';
import { baton, buildVoice, type Baton } from './voice';

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const w = window as typeof globalThis & {
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    return ctx;
  } catch {
    return null;
  }
}

/** Une note du carillon : attaque courte, déclin exponentiel — un « bip » doux, pas un beep. */
function ring(c: AudioContext, freq: number, at: number, dur: number, volume: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

/**
 * Le carillon : un appel montant (do5 → sol5, quinte juste). Deux notes,
 * jamais fort — la tablette vit à côté de la table, pas sur l'estrade.
 */
export function playPlayerTurnChime(): void {
  try {
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const t0 = c.currentTime + 0.03;
    ring(c, 523.25, t0, 0.38, 0.18); // do5
    ring(c, 783.99, t0 + 0.15, 0.45, 0.16); // sol5
  } catch {
    /* Le son ne casse jamais l'écran de table. */
  }
}

/**
 * Déverrouille l'audio au premier geste de la session (pointerdown/keydown) :
 * sur une tablette laissée sans interaction, Chrome garde sinon le contexte
 * suspendu tant qu'il n'a pas vu d'activation utilisateur. Once-only : le
 * premier geste suffit, ensuite rien à faire.
 */
export function primeAudioOnGesture(): void {
  const unlock = (): void => {
    void context()
      ?.resume()
      .catch(() => undefined);
  };
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
}

const PITCH = {
  do3: 130.81,
  mib3: 155.56,
  sol3: 196.0,
  do4: 261.63,
  mib4: 311.13,
  sol4: 392.0,
  la4: 440.0,
  do5: 523.25,
  mi5: 659.25,
  sol5: 783.99,
  do6: 1046.5,
};

/**
 * Les motifs du verdict — un par issue, écrits pour les cors de `voice.ts`,
 * dans la même tonalité. Le sens de la gamme s'entend — ce qui monte a gagné,
 * ce qui descend a cédé — et le POIDS suit le cran de l'issue : la timbale et
 * le bourdon ne se lèvent que pour les deux bouts. Une issue sans motif se tait.
 */
export const VERDICT_MOTIFS: Record<CombatOutcome, (b: Baton) => void> = {
  // do4 → sol4 → do5 : l'arpège majeur monte, et s'évase en accord tenu
  // (do5, mi5, sol5) qui enfle — un éclat de cloche au-dessus. La timbale
  // ouvre, un bourdon de quinte porte le tout : le triomphe.
  epic_win: (b) => {
    b.drum(0, 0.55);
    b.drone([PITCH.do3, PITCH.sol3], 0, 2.2, 1);
    b.horn(PITCH.do4, 0, 0.42, 1);
    b.horn(PITCH.sol4, 0.14, 0.42, 1);
    b.horn(PITCH.do5, 0.3, 0.4, 1);
    b.drum(0.58, 0.6);
    b.horn(PITCH.do5, 0.58, 1.3, 1, { swell: true });
    b.horn(PITCH.mi5, 0.58, 1.3, 0.8, { swell: true });
    b.horn(PITCH.sol5, 0.58, 1.3, 0.65, { swell: true });
    b.bell(PITCH.do6, 0.64, 1.8, 1);
  },
  // do4 → sol4 → do5 : le même arpège, sans le bourdon ni l'accord — la
  // dernière note tient, la timbale la pose. La victoire, ferme et brève.
  win: (b) => {
    b.horn(PITCH.do4, 0, 0.4, 1);
    b.horn(PITCH.sol4, 0.14, 0.4, 1);
    b.horn(PITCH.do5, 0.3, 0.85, 1.05);
    b.drum(0.3, 0.4);
  },
  // sol4 → sol4 : l'unisson — deux coups BOUCHÉS, à sec, la salle n'y répond
  // presque pas. Ni l'un ni l'autre ne montent, et la note qu'on attend après
  // ne vient pas : sans suite.
  stop: (b) => {
    b.horn(PITCH.sol4, 0, 0.13, 1.5, { bright: 0.4, room: 0.1 });
    b.horn(PITCH.sol4, 0.3, 0.1, 1.25, { bright: 0.35, room: 0.1 });
  },
  // sol4 → la4, vif : une seconde qui monte et FILE — la note s'aiguise en
  // s'en allant et ne résout sur aucune tonique. On ne sait pas où elle va :
  // la fuite.
  flee: (b) => {
    b.horn(PITCH.sol4, 0, 0.15, 1.25);
    b.horn(PITCH.la4, 0.13, 0.55, 1.25, { flee: true });
  },
  // do5 → sol4 → do4 : l'arpège de la victoire, renversé — et la timbale,
  // plus lourde, reçoit la chute. Ce qui descend a cédé.
  loss: (b) => {
    b.horn(PITCH.do5, 0, 0.4, 1);
    b.horn(PITCH.sol4, 0.14, 0.4, 1);
    b.horn(PITCH.do4, 0.3, 0.85, 1.05);
    b.drum(0.3, 0.5, 0.8);
  },
  // sol5 → mi5 → do5 → sol4 : l'arpège du triomphe, renversé de haut en bas
  // sur un bourdon — et ce qui tombait majeur ATterrit en accord MINEUR
  // (do4, mi♭4, sol3), tenu, plus lourd : le désastre laisse des marques.
  terrible_loss: (b) => {
    b.drum(0, 0.6, 0.85);
    b.drone([PITCH.do3, PITCH.mib3, PITCH.sol3], 0, 2.4, 1);
    b.horn(PITCH.sol5, 0, 0.4, 0.9);
    b.horn(PITCH.mi5, 0.14, 0.4, 0.9);
    b.horn(PITCH.do5, 0.3, 0.4, 0.95);
    b.horn(PITCH.sol4, 0.44, 0.38, 0.95);
    b.drum(0.62, 0.7, 0.75);
    b.horn(PITCH.do4, 0.62, 1.5, 1.05, { swell: true });
    b.horn(PITCH.mib4, 0.62, 1.5, 0.75, { swell: true });
    b.horn(PITCH.sol3, 0.62, 1.5, 0.6, { swell: true });
  },
};

/** Un motif en lecture — et de quoi le faire taire. */
export interface Playing {
  /** Le coupe sur un fondu court : la scène et sa salle ensemble. */
  stop(): void;
}

/** Le fondu d'une coupe, et le temps de rendre la voix après. */
const HUSH_MS = 120;
/** Au-delà, un motif a fini de parler — ses notes et la queue de sa salle :
 *  sa voix se rend, qu'il ait été coupé ou non. */
const MOTIF_TAIL_MS = 8_000;

/**
 * Le motif d'une issue — au moment où le verdict s'écrit. Chaque motif a sa
 * PROPRE voix, sa propre salle : il peut se taire (une correction de l'issue,
 * un combat qui reprend l'écran) sans emporter le carillon ni laisser traîner
 * sa queue de réverbération. Rend de quoi le couper ; sans contexte, rien.
 */
export function playVerdictMotif(outcome: CombatOutcome): Playing | null {
  try {
    const c = context();
    if (!c) return null;
    if (c.state === 'suspended') void c.resume().catch(() => undefined);
    const bus = c.createGain();
    bus.connect(c.destination);
    VERDICT_MOTIFS[outcome](baton(c, buildVoice(c, bus), c.currentTime + 0.03));
    const done = (): void => bus.disconnect();
    const tail = window.setTimeout(done, MOTIF_TAIL_MS);
    return {
      stop: () => {
        window.clearTimeout(tail);
        const now = c.currentTime;
        bus.gain.setValueAtTime(bus.gain.value, now);
        bus.gain.linearRampToValueAtTime(0, now + HUSH_MS / 1000);
        window.setTimeout(done, HUSH_MS + 40);
      },
    };
  } catch {
    return null; /* Le son ne casse jamais l'écran de table. */
  }
}
