/**
 * Un nom sur UNE ligne. Sur un écran public un nom ne se tronque jamais, et
 * il ne prend pas DEUX lignes : la place verticale est celle du nom de qui
 * joue, en grand. Un nom trop long pour sa ligne RÉTRÉCIT jusqu'au plancher
 * de son étage (la taille du palier dense — elle se lit à la même distance) ;
 * au-delà, il DÉFILE : lecture du début, voyage, lecture de la fin, retour.
 *
 * Le ratio vit dans `--fit`, posé sur le parent de la boîte et consommé par
 * la taille de police du texte (le CSS y applique le plancher par `max()`) :
 * un nom suit ainsi la taille HÉRITÉE de sa ligne — un créneau de l'ordre du
 * tour qui se pose et dégonfle (pilule → rang servi) emporte son nom dans le
 * même mouvement —, et la ligne, elle, garde TOUJOURS la hauteur de son
 * étage : une carte à nom long n'est pas plus courte qu'une autre.
 *
 * Le défilement est WAAPI, jamais une animation CSS : Chromium rejoue les
 * animations CSS d'un élément DÉPLACÉ (réordonnancement React de la colonne
 * du tour — leçon du rail). Les keyframes sont posées en LINÉAIRE : un easing
 * par keyframe combiné aux offsets explicites fausse le découpage des
 * segments (constaté + repro isolé).
 *
 * Sous prefers-reduced-motion : rien ne défile ni ne rétrécit — le nom se
 * replie, lignes équilibrées, comme il l'a toujours fait.
 */

import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

/** Lecture du début du nom avant le départ, en secondes. */
const READ_START_S = 2.4;
/** Lecture de la fin avant le retour, en secondes. */
const READ_END_S = 1.8;
/** Vitesse du défilement (px/s) : on le lit à 1–2 m, jamais une course. */
const SPEED_PX_S = 38;
const TRAVEL_MIN_S = 1.4;
const TRAVEL_MAX_S = 7;

const reducedMotion = (): MediaQueryList => window.matchMedia('(prefers-reduced-motion: reduce)');

/** Le va-et-vient du nom, sur `distance` px. Les pauses et les voyages se
 *  lisent comme une chronologie : lecture du début, voyage, lecture de la
 *  fin, retour. Un voyage approche une courbe douce par trois points (15 %,
 *  50 %, 85 % du chemin au quart, à la moitié, aux trois quarts du temps). */
function sweepOf(distance: number): { keyframes: Keyframe[]; duration: number } {
  const travel = Math.min(TRAVEL_MAX_S, Math.max(TRAVEL_MIN_S, distance / SPEED_PX_S));
  const total = READ_START_S + travel + READ_END_S + travel;
  const x = (share: number): string => `translateX(${-Math.round(distance * share)}px)`;
  const at = (seconds: number): number => seconds / total;
  /** Les trois points d'un voyage parti à `start` — `away` : vers la fin. */
  const leg = (start: number, away: boolean): Keyframe[] =>
    [0.25, 0.5, 0.75].map((time, i) => ({
      transform: x(away ? [0.15, 0.5, 0.85][i] : [0.85, 0.5, 0.15][i]),
      offset: at(start + travel * time),
    }));
  const back = READ_START_S + travel + READ_END_S;
  return {
    keyframes: [
      { transform: x(0), offset: 0 },
      { transform: x(0), offset: at(READ_START_S) },
      ...leg(READ_START_S, true),
      { transform: x(1), offset: at(READ_START_S + travel) },
      { transform: x(1), offset: at(back) },
      ...leg(back, false),
      { transform: x(0), offset: 1 },
    ],
    duration: total * 1000,
  };
}

/**
 * Ajuste le texte de `ref` à SA ligne. `ref` porte `.table-marquee` : la
 * boîte qui coupe (une ligne), son premier enfant le texte qui défile. Le
 * parent de la boîte consomme `--fit` ; la rangée (`li`) qui les porte sert
 * de repère de largeur — le sien ne dépend pas de la taille de police, celui
 * de la boîte si (le compte « ×2 » d'un groupe suit le nom en em).
 *
 * `text` et `tier` rejouent l'ajustement : le nom a changé, ou la taille
 * héritée de sa ligne (un créneau qui devient la pilule du tour).
 */
export function useFitLine(
  ref: RefObject<HTMLElement | null>,
  text: string,
  tier?: string | boolean,
): void {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const run = box.firstElementChild as HTMLElement | null;
    const host = box.parentElement;
    const row = box.closest('li') ?? box;
    if (!run || !host) return;
    let moving: Animation | null = null;
    let distance = 0;
    let alive = true;

    /** Le nom tient-il dans SA ligne, à la taille de son étage ? */
    const fit = (): void => {
      host.style.removeProperty('--fit');
      const natural = box.scrollWidth;
      const room = box.clientWidth;
      if (natural > room) host.style.setProperty('--fit', (room / natural).toFixed(4));
    };

    /** Ce qui dépasse après le plancher : ça défile. */
    const sync = (): void => {
      const over = Math.ceil(box.scrollWidth - box.clientWidth);
      if (reducedMotion().matches || over <= 1) {
        moving?.cancel();
        moving = null;
        box.removeAttribute('data-marquee');
        return;
      }
      box.setAttribute('data-marquee', '');
      const sweep = sweepOf(over);
      if (!moving) {
        moving = run.animate(sweep.keyframes, {
          duration: sweep.duration,
          iterations: Infinity,
        });
      } else if (over !== distance) {
        // Le trajet se règle en place : le nom ne repart pas du début pour
        // quelques pixels gagnés ou perdus.
        (moving.effect as KeyframeEffect).setKeyframes(sweep.keyframes);
        moving.effect!.updateTiming({ duration: sweep.duration });
      }
      distance = over;
    };

    const settle = (): void => {
      if (reducedMotion().matches) {
        moving?.cancel();
        moving = null;
        box.removeAttribute('data-marquee');
        host.style.removeProperty('--fit');
        return;
      }
      fit();
      sync();
    };

    settle();
    // La police arrive après coup : les lettres changent de largeur,
    // l'ajustement est repris — sauf si le nom est parti entre-temps.
    void document.fonts?.ready.then(() => {
      if (alive) settle();
    });

    // La rangée change de largeur (cadre, rotation, palier) : l'ajustement
    // entier est repris. La boîte ou le texte changent seuls (le compte d'un
    // groupe, un créneau qui dégonfle) : seul le défilement se règle.
    const widths = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target === row)) settle();
      else sync();
    });
    widths.observe(row);
    widths.observe(box);
    widths.observe(run);
    // Un nom hors du cadre (une colonne qui défile) n'a rien à lire : il se tait.
    const seen = new IntersectionObserver(([entry]) => {
      if (!moving) return;
      if (entry.isIntersecting) void moving.play();
      else moving.pause();
    });
    seen.observe(box);
    const motion = reducedMotion();
    const onMotion = (): void => settle();
    motion.addEventListener('change', onMotion);

    return () => {
      alive = false;
      moving?.cancel();
      widths.disconnect();
      seen.disconnect();
      motion.removeEventListener('change', onMotion);
      host.style.removeProperty('--fit');
      box.removeAttribute('data-marquee');
    };
  }, [ref, text, tier]);
}
