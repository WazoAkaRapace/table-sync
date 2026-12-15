/**
 * LA TOILE — la matière du départ du plateau, et le souffle qui reste.
 *
 * Le combat figé s'en va EN LUMIÈRE : chaque rangée, en s'effaçant, libère
 * des lueurs nées de son encre (le plan de release que `TableVerdict`
 * mesure), et elles partent dans le sens de la toile — elles MONTENT pour le
 * souffle d'or du triomphe ; un échec les fera tomber. Le plateau parti, la
 * scène continue de respirer : un champ se lève (ou tombe) jusqu'à la
 * clôture. La toile fait TENIR l'écran : le mot l'a entier.
 *
 * Un seul canvas, le temps du verdict seulement, plafonné (particules et
 * définition) : la tablette posée au bord de la table doit tenir son rythme.
 * Les couleurs sont celles des poussières d'or du splash (index.html) ; à la
 * bougie elles s'additionnent — elles brillent —, sur le parchemin elles se
 * posent. Rien ne tourne hors du verdict ni en arrière-plan, et sous
 * prefers-reduced-motion il n'y a pas de toile.
 */

import { useEffect, type RefObject } from 'react';
import { reducedMotion } from '../motion';
import { SPINE, type Cloth } from './grammar';

/** Le sens où part la lumière du plateau. */
export type Direction = 'up' | 'down';

/**
 * Ce qu'une rangée libère en s'effaçant : son encre (dans le repère de la
 * toile), l'instant où elle part, le temps de son fondu — et combien de
 * lueurs elle en rend.
 */
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
  span: number;
  count: number;
  /** Combien de lueurs cette rangée a déjà rendues. Le travail vit sur le
   *  plan lui-même : une toile REPRISE (une clôture annulée par une
   *  correction de l'issue) continue au lieu de rendre deux fois la même encre. */
  emitted: number;
}

/** Le plateau rendu à la toile, à l'instant où il commence de s'en aller. */
export interface Release {
  t0: number;
  dir: Direction;
  spots: Spot[];
}

/** Le plafond de la toile : les lueurs du plateau ET le souffle. */
const MAX_MOTES = 240;
/** Une lueur du souffle pour cette surface de scène. */
const MOTE_AREA = 4_800;
/** Le plafond de définition — au-delà, la tablette ne suit plus. */
const MAX_DPR = 2;
/** Combien de lueurs naissent par image au plus : le champ se remplit en douceur. */
const BIRTHS_PER_FRAME = 3;
/** Le souffle ne se lève qu'une fois le mot écrit : d'abord la lumière du plateau. */
const FIELD_AT = SPINE.wordAt + SPINE.word;

interface Mote {
  x: number;
  y: number;
  drift: number;
  rise: number;
  sway: number;
  hz: number;
  phase: number;
  age: number;
  life: number;
  size: number;
  peak: number;
  sprite: number;
}

/** Une toile : ses teintes sur le parchemin et à la bougie. Son sens lui vient
 *  du départ du plateau (`Release.dir`) — la même lumière monte ou tombe ; son
 *  budget (`clothBudget`) vit avec les partitions, dans la grammaire. */
interface Material {
  light: readonly string[];
  candle: readonly string[];
}

/** Les teintes des poussières du splash. Sur le parchemin, la lumière se pose
 *  — elle se lit si elle est PÂLE et chaude : l'or clair d'abord, l'éclat, la
 *  braise en dernière, une sur cinq. À la bougie elles s'additionnent : la
 *  teinte se fonce pour se lire sur l'encre retournée. */
const GOLD = ['#e0b04a', '#e0b04a', '#f3c56a', '#ffe7a3', '#ff9a4a'];
const GOLD_CANDLE = ['#d9b854', '#f3c56a', '#f3c56a', '#ffe7a3', '#ff9a4a'];

/** La braise qui meurt : la comète du splash, refroidie — de l'orange vif à
 *  l'ombre brune. Sur le parchemin elle se pose ; à la bougie elle s'additionne
 *  et garde ses tons mi-clarcs, pour se lire sur l'encre retournée. */
const EMBER = ['#ff9a4a', '#d98a3a', '#c9772f', '#b8975a', '#8a5a16'];
const EMBER_CANDLE = ['#ff9a4a', '#ff9a4a', '#e0b04a', '#d9b854', '#c9772f'];

/** L'encre qui pleut : la braise refroidie jusqu'au brun de l'encre — une
 *  braise vive sur cinq, le reste est retombé. À la bougie, la pluie garde
 *  ses braises pour se lire sur l'encre retournée. */
const INK_FALL = ['#8a5a16', '#6e4514', '#c9772f', '#54330f', '#3d2a1e'];
const INK_FALL_CANDLE = ['#c9772f', '#d98a3a', '#8a5a16', '#e0b04a', '#ff9a4a'];

const MATERIALS: Record<Exclude<Cloth, 'none'>, Material> = {
  'gold-updraft': { light: GOLD, candle: GOLD_CANDLE },
  'ember-fall': { light: EMBER, candle: EMBER_CANDLE },
  'ink-fall': { light: INK_FALL, candle: INK_FALL_CANDLE },
};

const rand = (min: number, max: number): number => min + Math.random() * (max - min);

/** Un passage doux d'un plateau à l'autre — l'entrée et la sortie d'une lueur. */
const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const channels = (color: string): string => {
  const n = Number.parseInt(color.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
};

/**
 * Une lueur est une image pré-dessinée — un cœur net, un halo long : la
 * dessiner coûte dix fois moins qu'un dégradé par image.
 */
function drawSprite(color: string): HTMLCanvasElement {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  const rgb = channels(color);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.2, `rgba(${rgb},0.92)`);
  grad.addColorStop(0.5, `rgba(${rgb},0.34)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * LA TOILE EN JEU. `release` : la lumière que le plateau rend en s'en allant,
 * né de son encre ; puis le souffle, un champ clairsemé dans la moitié d'où
 * il vient — le bas de la scène quand il monte. Rend de quoi l'arrêter.
 */
function playCloth(canvas: HTMLCanvasElement, material: Material, release: Release): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const dark = document.documentElement.classList.contains('ts-dark');
  const sprites = (dark ? material.candle : material.light).map(drawSprite);
  const blend = dark ? 'lighter' : 'source-over';
  const way = release.dir === 'down' ? -1 : 1;

  let width = 0;
  let height = 0;
  let cap = 0;
  let field = 0;
  /** Le cadre change (rotation, fenêtre) : la toile le suit — et un canvas qui
   * change de taille perd son contexte : on le repose. */
  const fit = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const box = canvas.getBoundingClientRect();
    width = box.width;
    height = box.height;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = blend;
    cap = Math.min(MAX_MOTES, Math.round((width * height) / (MOTE_AREA / 2)));
    field = Math.min(MAX_MOTES, Math.round((width * height) / MOTE_AREA));
  };

  const motes: Mote[] = [];
  /** Le plan de release, en travail — lu sur le plan lui-même : une toile
   *  reprise continue où elle en était, elle ne rend pas deux fois l'encre. */
  const spots = release.spots;
  /** Une lueur née de l'encre du plateau : plus large, plus vive — elle
   *  vient de quelque chose, et s'ouvre en naissant. */
  const bornOfInk = (x: number, y: number): Mote => {
    const size = rand(3.2, 8.5);
    return {
      x,
      y,
      drift: rand(-8, 8),
      rise: rand(30, 78) * (0.75 + size / 9),
      sway: rand(6, 20),
      hz: rand(0.2, 0.5),
      phase: rand(0, Math.PI * 2),
      age: 0,
      life: rand(2.4, 4),
      size,
      peak: rand(0.85, 1),
      sprite: Math.floor(Math.random() * sprites.length),
    };
  };
  /** Une lueur du souffle. */
  const bornOfAir = (): Mote => {
    const size = rand(2.2, 6.4);
    return {
      x: rand(-0.05, 1.05) * width,
      y: height * (way === 1 ? rand(0.4, 1.06) : rand(-0.06, 0.6)),
      drift: rand(-7, 7),
      rise: rand(24, 66) * (0.7 + size / 8),
      sway: rand(6, 22),
      hz: rand(0.2, 0.5),
      phase: rand(0, Math.PI * 2),
      age: 0,
      life: rand(2.8, 4.6),
      size,
      peak: rand(0.5, dark ? 1 : 0.95),
      sprite: Math.floor(Math.random() * sprites.length),
    };
  };

  const t0 = release.t0;
  let last = t0;
  let frame = 0;
  const tick = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now - t0;
    ctx.clearRect(0, 0, width, height);

    // Le plateau se libère : chaque rangée rend ses lueurs au fil de son fondu.
    for (const spot of spots) {
      if (t < spot.at || spot.emitted >= spot.count) continue;
      const done = Math.min(1, (t - spot.at) / spot.span);
      while (spot.emitted < spot.count * done && motes.length < cap) {
        motes.push(bornOfInk(spot.x + Math.random() * spot.w, spot.y + Math.random() * spot.h));
        spot.emitted += 1;
      }
    }
    // Puis le souffle.
    if (t >= FIELD_AT) {
      for (let n = 0; motes.length < field && n < BIRTHS_PER_FRAME; n += 1) motes.push(bornOfAir());
    }

    for (let i = motes.length - 1; i >= 0; i -= 1) {
      const m = motes[i];
      m.age += dt;
      if (m.age >= m.life) {
        motes.splice(i, 1);
        continue;
      }
      m.y -= way * m.rise * dt;
      m.x += m.drift * dt;
      const u = m.age / m.life;
      // Une lueur s'ouvre vite et se refroidit : pleine dès qu'elle naît — le
      // texte est encore là pour la lui rendre —, plus large d'abord (l'éclat
      // de la naissance), puis elle s'éteint en montant.
      const alpha = m.peak * smooth(0, 0.06, u) * (1 - smooth(0.42, 1, u));
      const sprite = sprites[m.sprite];
      if (alpha <= 0.004 || !sprite) continue;
      const sway =
        Math.sin(m.phase + m.age * m.hz * Math.PI * 2) * m.sway * Math.min(1, m.age / 0.8);
      const x = m.x + sway;
      const size = m.size * (1 + 0.5 * (1 - smooth(0, 0.22, u)));
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, x - size, m.y - size, size * 2, size * 2);
    }
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(tick);
  };

  /** En arrière-plan l'OS coupe les images : rien ne tourne que l'œil ne voit pas. */
  const wake = (): void => {
    cancelAnimationFrame(frame);
    if (document.visibilityState !== 'visible') return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const observer = new ResizeObserver(fit);
  observer.observe(canvas);
  fit();
  document.addEventListener('visibilitychange', wake);
  frame = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('visibilitychange', wake);
    ctx.clearRect(0, 0, width, height);
  };
}

/**
 * La toile d'un verdict, pendant qu'il parle. `release` : ce que le plateau
 * rend (`TableVerdict` le mesure au même instant) ; `live` faux (la clôture),
 * la toile s'arrête — ses dernières lueurs s'éteignent avec la page.
 */
export function useVerdictCloth(
  ref: RefObject<HTMLCanvasElement | null>,
  cloth: Cloth,
  live: boolean,
  releaseRef: RefObject<Release | null>,
): void {
  useEffect(() => {
    const canvas = ref.current;
    const release = releaseRef.current;
    // Pas de plan de release (un départ en fondu, la motion réduite) : pas de toile.
    if (!canvas || !live || !release || reducedMotion() || cloth === 'none') return;
    return playCloth(canvas, MATERIALS[cloth], release);
  }, [ref, cloth, live, releaseRef]);
}
