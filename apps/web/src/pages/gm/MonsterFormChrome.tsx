/**
 * Chrome épinglé du modal monstre custom — l'index de sections et la barre
 * d'action. Le contenu fait 3,6 à 4,9 hauteurs de panneau à toutes les
 * largeurs : Enregistrer doit rester à portée de doigt du premier au dernier
 * pixel (improvisation à la table, les joueurs attendent), et le MD doit
 * pouvoir sauter à une section sans scroller à l'aveugle.
 *
 * Deux pièces STRICTEMENT `position: sticky` (jamais fixed, jamais portal —
 * le scroll du modal est le fourreau du `Modal` partagé) :
 * - `MonsterFormNav` — l'index, épinglé en HAUT du panneau, opaque ;
 * - `MonsterFormBar` — Annuler / Enregistrer + la ligne « À corriger : … »,
 *   épinglé en BAS. Le modal hôte (`CustomMonstersTab`) pose la barre
 *   DANS le conteneur de tout le contenu (nav + champs + aperçu), dernier
 *   enfant avant l'aperçu dans le DOM ; `order-last` la repousse en
 *   DERNIER de la MISE EN PAGE : la position naturelle d'un sticky est sa
 *   boîte de mise en page, la barre reste donc épinglée au bord bas
 *   jusqu'au bout du contenu — alors que son ordre DOM (AVANT l'aperçu)
 *   laisse Tab atteindre Enregistrer avant les dés de l'aperçu.
 *
 * Le chrome porte `bg-sheet` (la surface des panneaux d'overlay, opaque) :
 * il cache le contenu qui défile dessous et se confond avec le panneau
 * quasi opaque (`.overlay-sheet`, 98 % du même token) — la couture ne se
 * voit pas (≤ ~1 % de canal, mesuré).
 *
 * Le padding de scroll du panneau est posé ICI, au montage du chrome : un
 * `scrollIntoView` doit atterrir SOUS la nav et AU-DESSUS de la barre, sinon
 * un saut près d'un bord reste recouvert. On remonte du chrome vers le
 * premier ancêtre dont `overflow-y` scrolle vraiment (on ne suppose pas que
 * l'élément `role="dialog"` est le fourreau), et on retire le padding au
 * démontage.
 */
import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonsterAbilityKey } from '@table-sync/shared';
import {
  ABILITY_KEYS,
  monsterDraftProblems,
  monsterDraftValid,
  type MonsterDraft,
  type MonsterDraftProblem,
} from '../../components/monsterDraft';
import { monsterAbilityShort } from '../../i18n/labels';

/** L'air sous la nav (et au-dessus de la barre) laissé à un saut — nav
 *  épinglée mesurée ~77 px (pt-5 qui recouvre le padding du panneau + puces
 *  44 + rangée + filet) : 92 px posent le titre visé ~15 px sous le filet. */
const SCROLL_PADDING_TOP = '92px';
/** La barre fait ~57 px seule, ~105 px avec la ligne « À corriger » — un
 *  saut `start` s'aligne en HAUT (côté barre sans objet) et un saut
 *  `center` recentre dans la région intérieure. */
const SCROLL_PADDING_BOTTOM = '84px';

const ABILITY_PREFIX = 'ability:';
const isAbilityProblem = (p: MonsterDraftProblem): p is `ability:${MonsterAbilityKey}` =>
  p.startsWith(ABILITY_PREFIX);

/** Le premier problème gagne, dans l'ordre du FORMULAIRE : nom, CA, PV, dés
 *  de vie, les six caractéristiques, puis les actions légendaires par tour.
 *  Ce n'est PAS l'ordre d'insertion du Set de `monsterDraftProblems` (qui
 *  pose les légendaires avant les caractéristiques) : suivi tel quel, un FOR
 *  à 0 avec 11 actions légendaires faisait sauter la caractéristique fautive
 *  située plus haut (revue CodeRabbit). */
const PROBLEM_ORDER: MonsterDraftProblem[] = [
  'name',
  'armorClass',
  'hitPoints',
  'hitDice',
  ...ABILITY_KEYS.map((k) => `${ABILITY_PREFIX}${k}` as MonsterDraftProblem),
  'legendaryActionsPerTurn',
];

/** Ancre `id` du champ fautif — les id sont posés par `MonsterFields`. */
const problemAnchor = (problem: MonsterDraftProblem): string => {
  switch (problem) {
    case 'name':
      return 'mcf-champ-nom';
    case 'armorClass':
      return 'mcf-champ-ca';
    case 'hitPoints':
      return 'mcf-champ-pv';
    case 'hitDice':
      return 'mcf-champ-des';
    case 'legendaryActionsPerTurn':
      return 'mcf-champ-par-tour';
    default:
      return `mcf-champ-carac-${problem.slice(ABILITY_PREFIX.length)}`;
  }
};

/** Le mot du champ fautif : son libellé, puis la raison du champ. */
const CHAMP_KEYS = {
  name: 'monstrecustom.nom',
  armorClass: 'monstrecustom.ca',
  hitPoints: 'monstrecustom.pv',
  hitDice: 'monstrecustom.des.de.vie',
  legendaryActionsPerTurn: 'monstrecustom.legendaire.par.tour',
} as const;
const WHY_KEYS = {
  armorClass: 'monstrecustom.ca.invalide',
  hitPoints: 'monstrecustom.pv.invalide',
  hitDice: 'monstrecustom.des.de.vie.invalide',
  legendaryActionsPerTurn: 'monstrecustom.legendaire.par.tour.invalide',
} as const;

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useModalScrollPadding(chromeRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let ancestor: HTMLElement | null = chromeRef.current;
    while (ancestor) {
      const overflowY = getComputedStyle(ancestor).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') break;
      ancestor = ancestor.parentElement;
    }
    const scroller = ancestor;
    if (!scroller) return undefined;
    scroller.style.scrollPaddingTop = SCROLL_PADDING_TOP;
    scroller.style.scrollPaddingBottom = SCROLL_PADDING_BOTTOM;
    return () => {
      scroller.style.scrollPaddingTop = '';
      scroller.style.scrollPaddingBottom = '';
    };
  }, [chromeRef]);
}

/** Les 12 sections du formulaire, dans l'ordre du DOM. « Défenses » ouvre la
 *  divulgation AVANT de sauter (un saut vers Défenses, c'est pour les éditer). */
const NAV_ENTRIES: readonly { id: string; labelKey: string; openDetails?: boolean }[] = [
  { id: 'mcf-identite', labelKey: 'monstrecustom.nav.identite' },
  { id: 'mcf-noyau', labelKey: 'monstrecustom.nav.noyau' },
  { id: 'mcf-caracteristiques', labelKey: 'monstrecustom.nav.caracteristiques' },
  { id: 'mcf-fp', labelKey: 'monstrecustom.nav.fp' },
  { id: 'mcf-vitesses', labelKey: 'monstrecustom.nav.vitesses' },
  { id: 'mcf-jets', labelKey: 'monstrecustom.nav.jets' },
  { id: 'mcf-competences', labelKey: 'monstrecustom.nav.competences' },
  { id: 'mcf-defenses', labelKey: 'monstrecustom.nav.defenses', openDetails: true },
  { id: 'mcf-traits', labelKey: 'monstrecustom.nav.traits' },
  { id: 'mcf-actions', labelKey: 'monstrecustom.nav.actions' },
  { id: 'mcf-legendaires', labelKey: 'monstrecustom.nav.legendaires' },
  { id: 'mcf-antre', labelKey: 'monstrecustom.nav.antre' },
] as const;

/** L'index de sections, épinglé en haut du panneau. `top: -20px` + pt-5 :
 *  le sticky épine au bord de la CONTENT box du panneau (mesuré), les
 *  `-5` recouvrent le padding — le contenu qui défile dessous ne luit
 *  jamais dans la bande. Une rangée qui défile HORIZONTALEMENT seulement
 *  (`overscroll-x-contain`, `no-scrollbar` — le piège historique de ce
 *  modal était vertical) : une puce coupée au bord droit est l'invite à
 *  balayer. Défilement vertical : la rangée ne scrolle pas (son contenu
 *  tient), le geste chaîne vers le panneau. */
export function MonsterFormNav() {
  const { t } = useTranslation();
  const navRef = useRef<HTMLElement>(null);
  useModalScrollPadding(navRef);

  const jump = (entry: (typeof NAV_ENTRIES)[number]) => {
    const target = document.getElementById(entry.id);
    if (!target) return;
    if (entry.openDetails) {
      const details = target.parentElement?.querySelector('details');
      if (details) details.open = true;
    }
    target.scrollIntoView({
      block: 'start',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
    // Le saut porte le FOCUS (l'idiome du lien d'évitement) : sans lui, Tab
    // repartait sur la puce de section suivante au lieu du premier champ de
    // la section choisie. `tabindex=-1` posé à la volée : la cible entre dans
    // le focus programmatique sans jamais apparaître dans l'ordre de Tab ;
    // `preventScroll` garde l'atterrissage sous la navigation.
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };

  return (
    <nav
      ref={navRef}
      aria-label={t('monstrecustom.sections')}
      className="sticky -top-5 z-10 -mx-5 bg-sheet border-b border-parchment-200 px-5 pt-5"
    >
      <div className="no-scrollbar scroll-smooth-touch flex gap-1.5 overflow-x-auto overscroll-x-contain py-1.5">
        {NAV_ENTRIES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => jump(entry)}
            className="min-h-11 shrink-0 whitespace-nowrap rounded-full border border-parchment-300 bg-parchment-100 px-3 text-xs font-medium text-ink-500 hover:bg-parchment-200"
          >
            {t(entry.labelKey)}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** La barre d'action épinglée en bas : la ligne « À corriger : … » (un tap
 *  porte au champ fautif), l'erreur API, puis Annuler / Enregistrer.
 *  `bottom: -20px` : même raison que la nav — recouvrir le padding-bas du
 *  panneau (le sticky épine au bord de sa content box), si bien qu'au bout
 *  du scroll la barre touche le bord ET le contenu défilant ne luit jamais
 *  dessous ; la marge négative du conteneur hôte mange ce même padding
 *  dans le flux. */
export function MonsterFormBar({
  draft,
  saving,
  editing,
  error,
  onCancel,
  onSave,
}: {
  draft: MonsterDraft;
  saving: boolean;
  editing: boolean;
  error: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  const problems = useMemo(() => monsterDraftProblems(draft), [draft]);
  const first = useMemo(() => PROBLEM_ORDER.find((p) => problems.has(p)) ?? null, [problems]);
  // La ligne ne dérive que du PREMIER problème : role="status" annonce UN
  // changement de champ fautif, pas chaque frappe.
  const message = useMemo(() => {
    if (!first) return '';
    const champ = isAbilityProblem(first)
      ? monsterAbilityShort(first.slice(ABILITY_PREFIX.length) as MonsterAbilityKey)
      : t(CHAMP_KEYS[first]);
    const why = isAbilityProblem(first)
      ? t('monstrecustom.carac.invalide')
      : first === 'name'
        ? ''
        : t(WHY_KEYS[first]);
    return t('monstrecustom.a.corriger', { champ, why: why ? ` — ${why}` : '' });
  }, [first, t]);

  const jumpToProblem = () => {
    if (!first) return;
    const anchor = document.getElementById(problemAnchor(first));
    if (!anchor) return;
    const field = anchor.matches('input, select, textarea')
      ? (anchor as HTMLElement)
      : (anchor.querySelector('input, select, textarea') as HTMLElement | null);
    const target = field ?? anchor;
    target.scrollIntoView({
      block: 'center',
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
    target.focus({ preventScroll: true });
  };

  return (
    <div className="sticky -bottom-5 z-10 order-last -mx-5 space-y-1 bg-sheet border-t border-parchment-200 px-5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-1">
      {error ? (
        // L'erreur API remplace la ligne de validité : une chose à la fois.
        <div role="alert" className="text-sm text-red-700">
          {error}
        </div>
      ) : first ? (
        <div role="status">
          <button
            type="button"
            onClick={jumpToProblem}
            className="min-h-11 w-full rounded-lg px-2 text-left text-xs font-medium text-orange-700 hover:bg-parchment-100"
          >
            {message}
          </button>
        </div>
      ) : null}
      {/* Même ordre que les modals d'ajout du traqueur (Annuler, puis
          l'action primaire à droite). Sous 360 px le libellé du primaire
          passait sur deux lignes (68 px) : text-sm + px-3 + min-h-11 en
          important — les règles hors couches de .btn-primary écrasent les
          utilitaires, et text-sm seul redescendait à 40 px. */}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="btn-ghost text-ink-700">
          {t('md.annuler')}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving || !monsterDraftValid(draft)}
          className="btn-primary flex-1 max-[359px]:min-h-11! max-[359px]:px-3! max-[359px]:text-sm! disabled:opacity-50"
        >
          {saving ? '…' : editing ? t('common.save') : t('md.ajouter.au.bestiaire')}
        </button>
      </div>
    </div>
  );
}
