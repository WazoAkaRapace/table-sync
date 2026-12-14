/**
 * Le glissement de la scène de l'écran de table. La scène est composée de
 * blocs centrés et de listes : au moindre événement (le repère « En jeu » qui
 * passe d'un camp à l'autre, une pastille qui expire, un état qui s'allonge),
 * une carte gagne ou perd une ligne — la plus haute colonne change de hauteur
 * et le bloc centré par ses marges sautait d'un demi-écart, d'une image à
 * l'autre. Ici tout cela GLISSE : même durée, même courbe que la cascade de la
 * colonne du tour. Sous prefers-reduced-motion : place immédiate.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';

/** La courbe de sortie de la maison (index.css la partage). */
export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
/** Un glissement : la durée d'un cran de la cascade. */
export const SHIFT_MS = 420;

export const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Glisse un élément de `dy` px jusqu'à sa place de mise en page. Pendant un
 * délai, il tient son ancienne place (fill backwards) — sans lui il se peint
 * déjà replacé puis repart en arrière. */
export function glide(el: HTMLElement, dy: number, delay = 0, duration = SHIFT_MS): Animation {
  return el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0px)' }], {
    duration,
    delay,
    easing: EASE_OUT,
    fill: 'backwards',
  });
}

/** La place de mise en page d'un élément, RELATIVE À SON PARENT. Jamais
 * `offsetTop` seul : un ancêtre qui prend une transform (le bloc de la scène
 * en glissement) devient l'`offsetParent` de tout ce qu'il porte — la même
 * rangée se mesurait alors dans un autre repère d'un rendu à l'autre. */
const placeOf = (el: HTMLElement): number => el.offsetTop - (el.parentElement?.offsetTop ?? 0);

/** Ce qui glisse : le bloc centré de la scène — le nom de qui joue et les
 * camps, qui se recentrent ensemble — et chaque carte sous une carte qui
 * change de hauteur. */
const GLIDING = '.table-scene, .table-list > li';

/**
 * Après chaque rendu de la scène : tout bloc ou rangée dont la place de mise
 * en page a changé y glisse. Les places se lisent sur la mise en page,
 * sourdes aux transforms en cours — un rendu qui ne déplace rien n'interrompt
 * donc jamais un glissement.
 *
 * `settle` passe AVANT la lecture des places, à chaque rendu : ce que la
 * scène règle hors de React (le nom de qui joue qui se pose ou se retire,
 * `TableCombatScreen`) fait partie du même mouvement — le bloc glisse d'un
 * tenant, jamais en deux temps.
 *
 * Rend `rest` : après ce que la scène subit SANS rendu (un redimensionnement,
 * une police qui se charge), ses places se reposent — elle ne glisse pas
 * depuis l'ancien cadre au prochain passage de tour.
 */
export function useSceneGlide(ref: RefObject<HTMLElement | null>, settle?: () => void): () => void {
  /** La place de chaque élément au rendu précédent. */
  const laid = useRef(new Map<HTMLElement, number>());
  const restRef = useRef<() => void>(() => {});

  /** Reposer la scène : retenir ses places telles qu'elles sont, sans rien glisser. */
  const rest = (): void => {
    laid.current = new Map(
      Array.from(
        ref.current?.querySelectorAll<HTMLElement>(GLIDING) ?? [],
        (el) => [el, placeOf(el)] as const,
      ),
    );
  };

  useLayoutEffect(() => {
    restRef.current = rest;
    settle?.();
    const was = laid.current;
    const now = new Map<HTMLElement, number>();
    const reduce = reducedMotion();
    const els = ref.current?.querySelectorAll<HTMLElement>(GLIDING) ?? [];
    for (const el of els) {
      const top = placeOf(el);
      const before = was.get(el);
      now.set(el, top);
      if (before === undefined || before === top) continue;
      const running = el.getAnimations().filter((a) => a.playState === 'running');
      let from = before;
      if (running.length > 0) {
        // Un glissement interrompu repart de là où l'œil le voit : l'ANCIENNE
        // place de mise en page (celle de l'animation en cours) portant sa
        // translation restante — jamais `top` : la nouvelle place est déjà
        // posée par ce rendu, et le bloc sautait d'un demi-déplacement.
        from = before + new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
        running.forEach((a) => a.cancel());
      }
      if (!reduce) glide(el, from - top);
    }
    laid.current = now;
  });

  // Un redimensionnement déplace la scène sans rendu : ses places se
  // reposent tout de suite.
  useEffect(() => {
    const onResize = (): void => restRef.current();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return useMemo(() => () => restRef.current(), []);
}
