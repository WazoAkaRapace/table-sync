/**
 * La colonne du tour de l'écran de table — l'ordre du combat en cercle depuis
 * le combattant courant, un créneau par combattant (ou par groupe de
 * monstres). Lecture seule.
 *
 * MOTION (le passage de tour) — LA RELÈVE, le même geste que le rail
 * d'initiative de la fiche : UN créneau voyage le premier — celui qui
 * traverse la file (le courant qui la quitte en avançant, celui qui y revient
 * au tour précédent) —, soulevé au-dessus du rang en pilule nuit : il occulte
 * proprement la file qu'il traverse au lieu de s'y mêler, puis se pose et
 * s'éteint en encre pâle — la taille fond comme la teinte. PUIS la file
 * cascade d'une place, de la tête vers la queue, l'une après l'autre, et
 * « Ensuite » se pose sur son créneau pendant la cascade.
 *
 * Tout ce qui a une place dans la file est DE la file, le filet de manche
 * compris : il glisse avec ses voisins. Figé, il sautait à sa nouvelle place
 * sous un créneau qui n'avait pas encore bougé. Ce qui APPARAÎT (un renfort,
 * un filet qui se pose, la marque « Ensuite ») n'a pas d'ancienne place : il
 * ne se montre qu'une fois que les créneaux voisins ont rangé les siennes.
 *
 * Un glissement se lit sur les positions de MISE EN PAGE (offsetTop, sourdes
 * aux transforms en cours) : un rendu qui ne change rien à la rangée laisse
 * donc les animations en cours achever leur chemin — seul un créneau qui
 * repart est interrompu, et il repart de là où l'œil le voit.
 *
 * Tout est WAAPI : aucune animation CSS sur les créneaux (Chromium rejoue les
 * animations finies d'un élément DÉPLACÉ — leçon du rail). Sous
 * prefers-reduced-motion : réassise immédiate.
 *
 * LE GEL (`frozen`) — le combat vient de se terminer : plus personne ne
 * joue. La pilule du courant s'ÉTEINT (le posé de la relève : teintes et
 * taille fondent ensemble), les vols en cours se posent, « Ensuite » se
 * retire, et plus rien ne bouge — le verdict se prononce sur cette file-là.
 */

import { memo, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cardColorDisplay } from '../../combatDisplay';
import { glide, reducedMotion } from './motion';
import { OneLine, RowMark, useCombatantName, useSlotName } from './TableParts';
import type { TableSpineItem, TableSpineSlot } from './tableModel';

/** La relève : le vol du créneau voyageur, tête → queue. */
const RELAY_MS = 520;
/** Le posé : la pilule s'éteint vers l'encre du créneau servi. */
const LAND_MS = 260;
/** Puis la file cascade d'une place, l'une après l'autre. */
const CASCADE_DELAY_MS = 220;
const STAGGER_MS = 45;
const MAX_STEPS = 6;
/** Une arrivée (un renfort, le filet qui se pose) se montre une fois que les
 * créneaux voisins ont rangé l'essentiel de leur glissement — jamais sous un
 * créneau qui occupe encore sa place. */
const ARRIVE_AFTER_MS = 120;
const ARRIVE_MS = 200;
/** Le créneau en vol : l'allure de la pilule courante, soulevé au-dessus du rang. */
const FLIGHT_CLASS = 'table-spine-row--flight';
/** Ce qui change de teinte quand la pilule s'éteint (les détails du créneau). */
const TINTED = '.table-spine-init, .table-spine-mark, .table-count';

type Prop = (typeof BOX)[number];
/** Les teintes d'un élément. */
const TINT = ['backgroundColor', 'borderColor', 'boxShadow', 'color'] as const;
/** Le créneau lui-même se DÉGONFLE en même temps : la pilule est plus haute
 * et d'un corps plus gras et plus grand que la rangée servie. */
const BOX = [
  ...TINT,
  'marginTop',
  'marginBottom',
  'paddingTop',
  'paddingBottom',
  'fontSize',
  'fontWeight',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
] as const;

type Style = Partial<Record<Prop, string>>;

function read(el: Element, props: readonly Prop[]): Style {
  const cs = getComputedStyle(el);
  const style: Style = {};
  for (const prop of props) style[prop] = cs[prop];
  return style;
}

/** Fond les valeurs d'avant vers celles d'après — uniquement ce qui a changé. */
function morph(el: HTMLElement, was: Style, duration: number): Animation | null {
  const keys = Object.keys(was) as Prop[];
  const now = read(el, keys);
  const changed = keys.filter((k) => now[k] !== was[k]);
  if (changed.length === 0) return null;
  const from: Style = {};
  const to: Style = {};
  for (const k of changed) {
    from[k] = was[k];
    to[k] = now[k];
  }
  return el.animate([from, to], { duration, easing: 'ease-out' });
}

/** Un rendu, mesuré : de quoi lire le glissement au rendu suivant. */
type Snapshot = {
  tops: Map<string, number>;
  order: string[];
  currentKey: string | null;
  nextKey: string | null;
};

/** Le créneau courant tel qu'il est rendu — de quoi l'éteindre au gel. */
type LiveNow = { key: string; box: Style; tints: Map<HTMLElement, Style> };

const isSlot = (it: TableSpineItem): it is TableSpineSlot => it.kind === 'slot';
const currentKeyOf = (items: TableSpineItem[]): string | null =>
  items.find((it): it is TableSpineSlot => isSlot(it) && it.isCurrent)?.key ?? null;

/** Un élément qui change de créneau. */
type Shift = { key: string; el: HTMLElement; from: number; to: number };

/** À la fin d'une animation — qu'elle s'achève ou qu'elle soit interrompue. */
const onSettled = (finished: Promise<unknown>, effect: () => void): void => {
  void finished.then(effect, effect);
};

function TableSpine({
  items,
  encounterKey,
  frozen,
}: {
  items: TableSpineItem[];
  /** Identité de la rencontre : un changement de combat est une arrivée, pas un glissement. */
  encounterKey: number;
  /** Le combat est terminé : la file se fige, plus personne ne joue (le verdict se prononce dessus). */
  frozen: boolean;
}) {
  const { t } = useTranslation();
  const nameOf = useCombatantName();
  // Le créneau dit son effectif : le « ×2 » de l'étiquette est muet.
  const spoken = useSlotName();
  const listRef = useRef<HTMLOListElement>(null);
  /** Chaque élément de la file, créneau ou filet de manche — tous glissent ensemble. */
  const rowEls = useRef(new Map<string, HTMLElement>());
  const prev = useRef<{
    key: number;
    snap: Snapshot;
    frozen: boolean;
    now: LiveNow | null;
  } | null>(null);
  /** L'animation en cours de chaque élément (relève, cascade, arrivée). */
  const animating = useRef(new Map<string, Animation>());
  /** Les vols en cours : à poser (rendre l'habit du créneau servi) quand ils finissent. */
  const flights = useRef(new Map<string, Animation>());
  /** Ce que le gel éteint : les fondus de la pilule du dernier courant. */
  const hushing = useRef<Animation[]>([]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const rows = rowEls.current;

    /** Le posé d'un vol : le créneau reprend son habit, les teintes et la
     * taille fondent. Rend ce qu'il a lancé — un vol qui repart l'annule. */
    const land = (key: string): Animation[] => {
      flights.current.delete(key);
      animating.current.delete(key);
      const el = rows.get(key);
      if (!el) return [];
      const tints = [...el.querySelectorAll<HTMLElement>(TINTED)].map(
        (node) => [node, read(node, TINT)] as const,
      );
      const box = read(el, BOX);
      el.classList.remove(FLIGHT_CLASS);
      el.style.zIndex = '';
      const fading = tints.map(([node, tint]) => morph(node, tint, LAND_MS));
      fading.push(morph(el, box, LAND_MS));
      return fading.filter((a): a is Animation => a !== null);
    };
    const settleNow = (): void => {
      animating.current.forEach((a) => a.cancel());
      animating.current.clear();
      hushing.current.forEach((a) => a.cancel());
      hushing.current = [];
      // `land` retire la clé courante pendant l'itération : la carte le permet.
      for (const key of flights.current.keys()) land(key).forEach((a) => a.cancel());
    };

    const tops = new Map<string, number>();
    rows.forEach((el, key) => tops.set(key, el.offsetTop));
    const order = items.flatMap((it) => (isSlot(it) ? [it.key] : []));
    const snap: Snapshot = {
      tops,
      order,
      currentKey: currentKeyOf(items),
      nextKey: items.find((it): it is TableSpineSlot => isSlot(it) && it.isNext)?.key ?? null,
    };
    // Le créneau courant, lu à chaque rendu EN DIRECT : la pilule telle
    // qu'elle est, de quoi l'éteindre quand le combat se fige.
    const nowEl = frozen || snap.currentKey === null ? undefined : rows.get(snap.currentKey);
    const now: LiveNow | null =
      nowEl && snap.currentKey
        ? {
            key: snap.currentKey,
            box: read(nowEl, BOX),
            tints: new Map(
              Array.from(
                nowEl.querySelectorAll<HTMLElement>(TINTED),
                (node) => [node, read(node, TINT)] as const,
              ),
            ),
          }
        : null;
    const before = prev.current;
    prev.current = { key: encounterKey, snap, frozen, now };
    if (!before || before.key !== encounterKey || reducedMotion()) {
      settleNow();
      return;
    }

    // LE GEL — le combat vient de se terminer. Plus personne ne joue : la
    // pilule du courant s'éteint (le posé de la relève — teintes et taille
    // fondent ensemble, vers l'encre pâle d'un créneau servi), les vols en
    // cours se posent, et plus rien ne bouge.
    if (frozen) {
      if (before.frozen) return;
      animating.current.forEach((a) => a.cancel());
      animating.current.clear();
      for (const key of flights.current.keys()) land(key);
      const was = before.now;
      const el = was ? rows.get(was.key) : undefined;
      hushing.current = [];
      if (was && el) {
        for (const [node, tint] of was.tints) {
          const fade = morph(node, tint, LAND_MS);
          if (fade) hushing.current.push(fade);
        }
        const fade = morph(el, was.box, LAND_MS);
        if (fade) hushing.current.push(fade);
      }
      return;
    }

    const was = before.snap;
    /** Distance parcourue dans la rangée (en créneaux) par un candidat voyageur. */
    const travel = (key: string | null): number => {
      const from = key === null ? -1 : was.order.indexOf(key);
      const to = key === null ? -1 : order.indexOf(key);
      return from < 0 || to < 0 ? 0 : Math.abs(to - from);
    };
    // La relève : UN SEUL voyageur — celui qui traverse la file.
    const voyager: string | null = [was.currentKey, snap.currentKey].reduce<string | null>(
      (best, key) => (travel(key) > travel(best) ? key : best),
      null,
    );

    // Ce qui glisse, de la TÊTE de la nouvelle file vers la queue : la cascade
    // part de la tête. (L'ordre de la carte est un ordre de montage — il ne dit
    // rien de l'ordre affiché.)
    const sliding: Shift[] = [];
    for (const [key, el] of rows) {
      const to = tops.get(key);
      const laid = was.tops.get(key);
      if (to !== undefined && laid !== undefined && laid !== to)
        sliding.push({ key, el, from: laid, to });
    }
    sliding.sort((a, b) => a.to - b.to);

    /** Le départ en cascade de chaque créneau qui glisse. */
    const delays = new Map<string, number>();
    let pos = 0;
    for (const shift of sliding) {
      const { key, el, to } = shift;
      // Départ : là où l'œil voit le créneau — l'ANCIENNE mise en page (celle
      // de l'animation en cours) portant sa translation restante. Lu sur le
      // rect, on lirait la NOUVELLE mise en page, déjà posée par ce rendu : le
      // créneau sautait d'un cran (286 px mesurés sur une relève interrompue)
      // avant de glisser. Un fondu d'arrivée ne porte pas de transform : il
      // se poursuit, et le créneau part de son ancienne place.
      const previous = animating.current.get(key);
      if (previous) {
        const transform = getComputedStyle(el).transform;
        if (transform !== 'none') {
          // `shift.from` vaut encore `laid`, l'ancienne place de mise en page.
          shift.from += new DOMMatrixReadOnly(transform).m42;
          previous.cancel();
        }
      }
      const landed = flights.current.has(key) ? land(key) : null;
      if (key === voyager) {
        // Un vol qui repart n'a pas le temps de se poser. fill backwards :
        // PENDANT son chemin le créneau tient son ancienne place.
        landed?.forEach((a) => a.cancel());
        el.classList.add(FLIGHT_CLASS);
        el.style.zIndex = '3';
        const flight = glide(el, shift.from - to, 0, RELAY_MS);
        animating.current.set(key, flight);
        flights.current.set(key, flight);
        // Seul le vol COURANT se pose lui-même : un vol interrompu a déjà été
        // remplacé (il revole) ou posé par le passage suivant.
        onSettled(flight.finished, () => {
          if (flights.current.get(key) === flight) land(key);
        });
        continue;
      }
      // La tête de la nouvelle file part première, la suite suit — l'écart
      // plafonné (une longue file ne rallonge pas le passage de tour).
      const delay = CASCADE_DELAY_MS + Math.min(pos, MAX_STEPS) * STAGGER_MS;
      const cascade = glide(el, shift.from - to, delay);
      delays.set(key, delay);
      pos += 1;
      animating.current.set(key, cascade);
      onSettled(cascade.finished, () => {
        if (animating.current.get(key) === cascade) animating.current.delete(key);
      });
    }

    /** Quand une place est libre : les créneaux voisins — au-dessus comme
     * au-dessous, le sien compris — ont rangé l'essentiel de leur glissement. */
    const freedAt = (top: number): number => {
      let above = 0;
      let below = 0;
      for (const s of sliding) {
        if (s.to <= top) above = delays.get(s.key) ?? 0;
        else {
          below = delays.get(s.key) ?? 0;
          break;
        }
      }
      return Math.max(above, below) + ARRIVE_AFTER_MS;
    };
    const reveal = (el: HTMLElement, at: number): Animation =>
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: at,
        duration: ARRIVE_MS,
        easing: 'ease-out',
        fill: 'backwards',
      });

    // Ce qui APPARAÎT — un renfort, le filet de manche qui se pose.
    rows.forEach((el, key) => {
      if (was.tops.has(key)) return;
      const fade = reveal(el, freedAt(tops.get(key) ?? 0));
      animating.current.set(key, fade);
      onSettled(fade.finished, () => {
        if (animating.current.get(key) === fade) animating.current.delete(key);
      });
    });

    // « Ensuite » se pose sur son créneau une fois la place libre.
    if (was.nextKey !== snap.nextKey) {
      const next = snap.nextKey ? rows.get(snap.nextKey) : undefined;
      const mark = next?.querySelector<HTMLElement>('.table-ensuite');
      if (next && mark) reveal(mark, freedAt(next.offsetTop));
    }
  });

  const verbal = (slot: TableSpineSlot): string => {
    const parts = [
      spoken(slot),
      slot.initiative === null
        ? t('combat.initiative.non.lancee')
        : t('combat.initiative.n', { n: slot.initiative }),
    ];
    if (slot.defeated) parts.push(t('combat.vaincu'));
    // Figé, le tour n'appartient plus à personne : personne ne joue, personne ne suit.
    if (!frozen && slot.isCurrent) parts.push(t('combat.tour.en.cours'));
    if (!frozen && slot.isNext) parts.push(t('table.ensuite'));
    return parts.join(', ');
  };

  return (
    <ol ref={listRef} className="table-spine">
      {items.map((item) => {
        const key = item.kind === 'round' ? `round-${item.nextRound}` : item.key;
        // Figé : plus de courant ni de suivant — l'ancien courant lit servi.
        const current = item.kind === 'slot' && item.isCurrent && !frozen;
        const next = item.kind === 'slot' && item.isNext && !frozen;
        const served = item.kind === 'slot' && (item.served || (frozen && item.isCurrent));
        return (
          <li
            key={key}
            ref={(el) => {
              if (el) rowEls.current.set(key, el);
              else rowEls.current.delete(key);
            }}
            className={
              item.kind === 'round'
                ? 'table-spine-round'
                : `table-spine-row ${current ? 'table-spine-row--now' : ''} ${
                    served ? 'table-spine-row--served' : ''
                  } ${next ? 'table-spine-row--next' : ''}`
            }
            aria-current={current ? 'true' : undefined}
            data-turn={current ? 'now' : next ? 'next' : undefined}
          >
            {item.kind === 'round' ? (
              t('combat.tour', { round: item.nextRound })
            ) : (
              <>
                <span className="sr-only">{verbal(item)}</span>
                <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-3">
                  {next && <RowMark kind="next" className="table-ensuite" />}
                  <span
                    className="table-spine-mark"
                    style={
                      item.cardColor
                        ? {
                            backgroundColor: cardColorDisplay(item.cardColor),
                            borderColor: 'transparent',
                          }
                        : undefined
                    }
                  />
                  {/* Le nom tient sur UNE ligne, jamais tronqué : trop long, il
                      rétrécit puis défile (fitLine.ts) — « Créature inconnue ×2 »,
                      l'étiquette la plus lue de l'écran, reste entière. Le compte
                      d'un groupe reste en bout de ligne. */}
                  <span className="table-spine-label">
                    <OneLine
                      text={nameOf({ name: item.label, nameHidden: item.nameHidden })}
                      tier={current}
                      className={item.defeated ? 'line-through' : ''}
                    />
                    {item.count > 1 && <span className="table-count">×{item.count}</span>}
                  </span>
                  <span className="table-spine-init">{item.initiative ?? '—'}</span>
                </span>
              </>
            )}
          </li>
        );
      })}
      {/* La place du filet « Tour N+1 », tant qu'il n'est pas posé (il arrive au
          premier passage de tour) : sans elle la colonne grandirait d'un bloc
          ce tour-là, et le nom en grand s'effacerait. Hors de la file : elle ne
          glisse avec rien. */}
      {!items.some((it) => it.kind === 'round') && (
        <li className="table-spine-void" aria-hidden="true" />
      )}
    </ol>
  );
}

/** La rangée seule réveille la colonne : un rendu de la page qui ne la change
 *  pas ne doit pas interrompre un passage de tour en cours. */
export default memo(TableSpine);
