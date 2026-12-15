/**
 * LE VERDICT — l'issue d'un combat, prononcée à la table.
 *
 * Le troisième moment de l'écran de table, entre la relève et la couverture,
 * et la poignée de main entre les deux : le combat se FIGE tel que l'écran
 * l'a montré (le sang se retire, le nom de qui jouait se retire avec l'encre
 * de la couverture), puis le plateau S'EN VA EN LUMIÈRE — chaque rangée
 * s'efface en rendant son encre à la toile, qui monte — et l'issue S'ÉCRIT
 * sur la page entière, avec les gestes de la couverture : balayage d'encre,
 * double règle, anneau de braise. Puis la page se referme (le retrait du
 * splash de boot) et la couverture se repose.
 *
 * UNE PHRASE, SIX TONS. Tout ce qui est commun vit ici — le départ du
 * plateau, le mot, la ligne serif, les temps, la clôture ; ce qui distingue
 * une issue est sa partition (`grammar.ts`) : le sens du geste, la
 * ponctuation, la toile. Une correction de l'issue re-prononce le mot sans
 * recommencer le départ — et si elle tombe pendant la fermeture, le verdict
 * repart de la phrase : la page revient, la correction doit être lue.
 *
 * Un combat qui reprend l'écran (`cut`) referme le verdict vite, et coupe son
 * motif. Sous prefers-reduced-motion, le verdict est écrit d'une pièce :
 * mêmes temps de lecture, aucun geste — et la couverture se repose sans
 * chorégraphie. La couche est muette pour les lecteurs d'écran : le résumé du
 * bandeau dit l'issue.
 */

import type { CSSProperties, RefObject } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { combatOutcomeLabel } from '../../../combatDisplay';
import { reducedMotion } from '../motion';
import { playVerdictMotif, type Playing } from '../turnSound';
import { useVerdictCloth, type Direction, type Release, type Spot } from './cloth';
import {
  SPINE,
  VERDICT_SCORES,
  clothBudget,
  verdictHold,
  type Cloth,
  type Departure,
} from './grammar';
import type { TableVerdict as Verdict } from './model';

type Beat = 'saying' | 'closing';

/** Une rangée s'efface en soupirant : elle tient, cède, s'achève — le temps
 *  que son encre rende ses lueurs, au fil de son fondu. */
const EASE_FADE = 'cubic-bezier(0.4, 0, 0.6, 1)';
/** L'encre d'une rangée : ce qui s'en va en lumière — son nom, son initiative,
 *  sa vie, ses marques, son compte. */
const INK =
  '.table-marquee-run, .table-init, .table-spine-init, .table-hp, .table-feel, .table-member, .table-mark, .table-spine-mark, .table-count';
/** Un bloc sans encre repérée (une tête de colonne, le filet « Tour 2 ») ne
 *  rend que sa moitié centrale : le texte y est court et centré. */
const BLOCK_SHARE = 0.5;
/** Le pas d'une rangée qui s'en va : elle se soulève (ou se pose) en
 *  s'effaçant. Sans toile le geste porte seul — le pas est plus grand. */
const LEAVE_PX = 14;
const LEAVE_BARE_PX = 26;
/** Le glissement de côté (la fuite) : la colonne des héros file deux fois
 *  plus loin — c'est elle qui court. Sa tête ne court pas : elle s'éteint. */
const LEAVE_SIDE_PX = 48;
const LEAVE_SIDE_HEAD = 160;
/** Une lueur pour cette surface d'encre ; le budget en dépend de la toile
 *  (`clothBudget`). */
const INK_AREA = 650;
/** Ce qu'une colonne porte d'autre s'éteint avec sa dernière rangée. */
const CAMP_TAIL = 240;
/** L'identifiant du dégradé de braise — un seul verdict à l'écran à la fois. */
const EMBER = 'table-verdict-ember';

/**
 * LE DÉPART DU PLATEAU : sous le verdict, les camps s'effacent rangée après
 * rangée, dans le sens du départ — du bas vers le haut quand la table a
 * gagné, de haut en bas quand elle a cédé ; en fondu d'une pièce sans vague.
 * Avec une toile, chaque rangée rend son encre au plan `release` (lu par
 * `cloth.ts`) : les lueurs naissent OÙ était le texte, AU MOMENT où il
 * s'efface. Tout est WAAPI, en transform et opacité, et se pose d'une pièce
 * sous motion réduite.
 */
function useVerdictScene(
  stageRef: RefObject<HTMLElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  departure: Departure,
  cloth: Cloth,
  encounterId: number,
  release: RefObject<Release | null>,
): void {
  useLayoutEffect(() => {
    const cols = stageRef.current?.querySelector<HTMLElement>('.table-cols');
    if (!cols) return;
    const running: Animation[] = [];
    const still = reducedMotion();
    const play = (el: Element | null, frames: Keyframe[], delay: number, duration: number) => {
      if (el)
        running.push(
          el.animate(frames, {
            delay: still ? 0 : delay,
            duration: still ? 0 : duration,
            easing: EASE_FADE,
            fill: 'both',
          }),
        );
    };
    const finish = (): void => {
      running.forEach((a) => a.cancel());
      release.current = null;
    };

    if (departure === 'fade') {
      // Sans vague : la page s'estompe d'une pièce — et sans vague, pas de toile.
      play(cols, [{ opacity: 1 }, { opacity: 0 }], SPINE.dissolveAt, SPINE.dissolveRow);
      return finish;
    }

    // La fuite : pas de vague — tout part d'un même mouvement, d'un même côté.
    const side = departure === 'side';
    const dir: Direction = departure === 'down' ? 'down' : 'up';
    // La toile naît d'un départ vertical (la lumière monte ou tombe), jamais d'un glissement.
    const lit = cloth !== 'none' && !still && !side;
    const canvas = lit ? (canvasRef.current?.getBoundingClientRect() ?? null) : null;
    const spots: Spot[] = [];
    let wanted = 0;
    /** L'encre d'un bloc, rendue à la toile : dans son repère, au temps de son
     *  fondu, au fil de celui-ci. */
    const releaseInk = (el: Element, at: number): void => {
      if (!canvas) return;
      const inks = Array.from(el.querySelectorAll(INK))
        .map((ink) => ink.getBoundingClientRect())
        .filter((r) => r.width >= 3 && r.height >= 3);
      if (inks.length === 0) {
        // Pas d'encre repérée : le centre du bloc.
        const r = el.getBoundingClientRect();
        const w = r.width * BLOCK_SHARE;
        inks.push(new DOMRect(r.left + (r.width - w) / 2, r.top, w, r.height));
      }
      for (const r of inks) {
        const count = (r.width * r.height) / INK_AREA;
        wanted += count;
        spots.push({
          x: r.left - canvas.left,
          y: r.top - canvas.top,
          w: r.width,
          h: r.height,
          at,
          span: SPINE.dissolveRow,
          count,
          emitted: 0,
        });
      }
    };

    /** Le trajet d'une rangée, sur un seul axe : elle se soulève, se pose,
     *  ou file sur le côté. */
    const slide = (px: number): string => (side ? `translateX(${px}px)` : `translateY(${px}px)`);
    const lift = (departure === 'down' ? 1 : -1) * (lit ? LEAVE_PX : LEAVE_BARE_PX);
    const stepOf = (camp: HTMLElement): string =>
      side ? slide(-LEAVE_SIDE_PX * (camp.dataset.camp === 'heroes' ? 2 : 1)) : slide(lift);
    for (const camp of Array.from(cols.querySelectorAll<HTMLElement>('[data-camp]'))) {
      const head = camp.querySelector(':scope > .table-colhead');
      const rows = Array.from(
        camp.querySelectorAll<HTMLElement>(':scope > .table-list > li, :scope > .table-spine > li'),
      );
      /** L'instant où part le bloc de rang donné : les blocs de la colonne
       *  suivent d'un écrit, sur la fenêtre commune. */
      const gap = Math.min(SPINE.dissolveMaxGap, SPINE.dissolveWindow / Math.max(1, rows.length));
      const leave = (rank: number): number => SPINE.dissolveAt + gap * rank;
      const step = stepOf(camp);
      /** L'ordre de la vague : le bas d'abord quand la lumière monte, la tête
       *  d'abord quand elle tombe — et d'un bloc, de côté. */
      const rankOf = (i: number): number => (dir === 'up' ? rows.length - 1 - i : i + 1);
      const headAt = side
        ? SPINE.dissolveAt + LEAVE_SIDE_HEAD
        : leave(dir === 'up' ? rows.length : 0);
      rows.forEach((el, i) => {
        const at = side ? SPINE.dissolveAt : leave(rankOf(i));
        play(
          el,
          [
            { opacity: 1, transform: slide(0) },
            { opacity: 0, transform: step },
          ],
          at,
          SPINE.dissolveRow,
        );
        // Le créneau vide ne porte qu'une ligne : il s'efface, il ne rend rien.
        if (!el.classList.contains('table-spine-void')) releaseInk(el, at);
      });
      play(head, [{ opacity: 1 }, { opacity: 0 }], headAt, SPINE.dissolveRow);
      if (head) releaseInk(head, headAt);
      play(
        camp,
        [{ opacity: 1 }, { opacity: 0 }],
        headAt + SPINE.dissolveRow - CAMP_TAIL,
        CAMP_TAIL,
      );
    }

    if (!canvas) return finish;
    // Le plateau a un budget : un combat dense rend la même lumière, plus rare.
    const scale = Math.min(1, clothBudget(cloth) / wanted);
    release.current = {
      t0: performance.now(),
      dir,
      spots: spots
        .map((spot) => ({ ...spot, count: spot.count * scale }))
        .filter((spot) => spot.count >= 0.25),
    };
    return finish;
  }, [stageRef, canvasRef, departure, cloth, encounterId, release]);
}

/** Les deux moitiés d'un anneau en capsule autour du mot. Elles partent du bas
 *  et se referment EN HAUT : l'anneau MONTE, comme le mot qu'il couronne. */
function capsuleHalves(w: number, h: number): [string, string] {
  const inset = 2; // le trait n'est pas coupé par le cadre
  const x = inset;
  const y = inset;
  const right = w - inset;
  const bottom = h - inset;
  const cx = w / 2;
  const r = Math.min((h - inset * 2) / 2, (w - inset * 2) / 2);
  const n = (v: number): number => Math.round(v * 100) / 100;
  return [
    `M ${n(cx)} ${n(bottom)} H ${n(x + r)} A ${r} ${r} 0 0 1 ${n(x)} ${n(bottom - r)} V ${n(y + r)} A ${r} ${r} 0 0 1 ${n(x + r)} ${n(y)} H ${n(cx)}`,
    `M ${n(cx)} ${n(bottom)} H ${n(right - r)} A ${r} ${r} 0 0 0 ${n(right)} ${n(bottom - r)} V ${n(y + r)} A ${r} ${r} 0 0 0 ${n(right - r)} ${n(y)} H ${n(cx)}`,
  ];
}

/**
 * L'anneau de braise : il suit la boîte du mot — sa TAILLE, jamais sa
 * position (un ancêtre en transform, le mot qui monte, ne le change pas). Le
 * dégradé est celui des couleurs du splash, de la comète à l'or ; il se lit
 * dans l'espace du cadre, d'un bout à l'autre de l'anneau.
 */
function EmberRing() {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current;
    const paths = svg ? Array.from(svg.querySelectorAll<SVGPathElement>('path')) : [];
    const gradient = svg?.querySelector<SVGLinearGradientElement>('linearGradient') ?? null;
    if (!svg || !gradient || paths.length !== 2) return;
    const draw = (): void => {
      const w = svg.clientWidth;
      const h = svg.clientHeight;
      if (w === 0 || h === 0) return;
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      gradient.setAttribute('x2', String(w));
      capsuleHalves(w, h).forEach((d, i) => paths[i]?.setAttribute('d', d));
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  return (
    <svg ref={ref} className="table-verdict-ring" aria-hidden="true">
      <defs>
        <linearGradient id={EMBER} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#ff9a4a" />
          <stop offset="0.55" stopColor="#e0b04a" />
          <stop offset="1" stopColor="#f3c56a" />
        </linearGradient>
      </defs>
      <path pathLength={1} fill="none" stroke={`url(#${EMBER})`} />
      <path pathLength={1} fill="none" stroke={`url(#${EMBER})`} />
    </svg>
  );
}

export default function TableVerdict({
  verdict,
  cut,
  stageRef,
  onAgain,
  onClosing,
  onDone,
}: {
  verdict: Verdict;
  /** Un combat en direct reprend l'écran : le verdict se referme vite. */
  cut: boolean;
  /** Le cadre du plateau figé — il s'y dissout, la toile le couvre. */
  stageRef: RefObject<HTMLElement | null>;
  /** Le verdict se re-prononce (une correction pendant la fermeture) : la
   *  page revient. */
  onAgain: () => void;
  onClosing: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const outcome = verdict.outcome;
  const score = outcome === null ? null : VERDICT_SCORES[outcome];
  const label = outcome === null ? '' : combatOutcomeLabel(outcome, t);
  const aside = outcome === null ? '' : t(`combat.issue.${outcome}.aide`);
  const [beat, setBeat] = useState<Beat>('saying');
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Ce que le plateau rend à la toile — posé par le départ, lu par la toile. */
  const release = useRef<Release | null>(null);
  /**
   * Le départ du plateau — et la toile qui en naît — appartiennent à la
   * CLÔTURE, pas à la partition : ils se jouent une fois, à la pose du
   * verdict. Une correction de l'issue change le mot, sa ponctuation, jamais
   * le départ : le plateau ne revient pas. (Passée la couverture, un verdict
   * corrigé se remonte, plateau repeint : nouveau départ.)
   */
  const scene = useRef({ departure: score?.departure ?? 'fade', cloth: score?.cloth ?? 'none' });
  /** Le motif du verdict : celui qui joue, et le délai de celui qui vient. */
  const motif = useRef<Playing | null>(null);
  const motifTimer = useRef(0);

  useVerdictScene(
    stageRef,
    canvasRef,
    scene.current.departure,
    scene.current.cloth,
    verdict.encounterId,
    release,
  );

  // La place du verdict est celle du nom de qui jouait : le bloc s'en retire
  // et garde sa boîte — le mot s'écrit exactement où il se lisait. Sans cette
  // place (un combat dense : le bloc est hors du flux), le haut du cadre.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const turn = stage?.querySelector<HTMLElement>('.table-turn');
    if (!stage || !turn || turn.hasAttribute('data-out')) return;
    const top = turn.getBoundingClientRect().top - stage.getBoundingClientRect().top;
    rootRef.current?.style.setProperty('--verdict-top', `${Math.round(top)}px`);
  }, [stageRef]);

  // Le temps du verdict, puis la clôture : il se compte depuis que la phrase
  // est posée — le temps de la lire, au fond comme au premier rang. Une
  // correction de l'issue (une autre partition) recommence ce temps — le mot
  // se re-prononce.
  useEffect(() => {
    const id = window.setTimeout(() => setBeat('closing'), verdictHold(score, reducedMotion()));
    return () => window.clearTimeout(id);
  }, [outcome, score]);

  /** Le motif se tait : celui qui vient encore, et celui qui joue, sur un
   *  fondu. */
  const hush = useCallback((): void => {
    window.clearTimeout(motifTimer.current);
    motif.current?.stop();
    motif.current = null;
  }, []);

  // Une AUTRE clôture arrive pendant que le verdict referme — le MD corrige
  // l'issue dans le fondu : il repart de la phrase, et la page avec lui.
  // Sans cela, le minuteur de l'ancienne clôture effaçait la correction avant
  // qu'elle soit lue — et, déjà prononcée, elle ne se représentait plus.
  const saidKey = useRef(verdict.key);
  useEffect(() => {
    if (saidKey.current === verdict.key) return;
    saidKey.current = verdict.key;
    hush();
    setBeat('saying');
    onAgain();
  }, [verdict.key, hush, onAgain]);

  // Un combat qui reprend l'écran : le verdict se referme vite, et son motif
  // avec lui — le son du verdict ne joue pas sur le combat revenu.
  useEffect(() => {
    if (!cut) return;
    hush();
    setBeat('closing');
  }, [cut, verdict.key, hush]);

  // La clôture : la page se referme (l'écran la fond), puis le verdict rend
  // le combat — à la couverture, ou au combat qui l'a repris.
  useEffect(() => {
    if (beat !== 'closing') return;
    onClosing();
    const ms = reducedMotion() ? 0 : cut ? SPINE.cut : SPINE.close;
    const id = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(id);
  }, [beat, cut, onClosing, onDone]);

  // Le motif sonore, au moment où le mot s'écrit. Une correction lui
  // substitue le motif de la nouvelle issue, une reprise du combat le coupe.
  // Seule la clôture naturelle le laisse finir : sa queue de salle s'éteint
  // sous la couverture — le démontage ne coupe donc que le délai.
  useEffect(() => {
    if (outcome === null) return;
    motifTimer.current = window.setTimeout(() => {
      motif.current = playVerdictMotif(outcome);
    }, SPINE.wordAt);
    return () => window.clearTimeout(motifTimer.current);
  }, [outcome]);

  useVerdictCloth(canvasRef, scene.current.cloth, beat === 'saying', release);

  return (
    <div ref={rootRef} className="table-verdict" aria-hidden="true" data-beat={beat}>
      <canvas ref={canvasRef} className="table-verdict-cloth" />
      {score && (
        <div
          key={outcome}
          className="table-verdict-saying"
          data-polarity={score.polarity}
          data-punctuation={score.punctuation}
          data-grade={score.grade}
          style={{ '--verdict-chars': label.length } as CSSProperties}
        >
          <div className="table-verdict-wordbox">
            {score.punctuation === 'ring' && <EmberRing />}
            <p className="table-verdict-word">
              <span className="table-verdict-ink">{label}</span>
              {score.punctuation === 'ring' && <span className="table-verdict-glint">{label}</span>}
            </p>
          </div>
          <span className="table-verdict-rule" />
          <p className="table-verdict-aside">{aside}</p>
        </div>
      )}
    </div>
  );
}
