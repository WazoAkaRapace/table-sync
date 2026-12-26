/**
 * Sélections bornées du catalogue de classe — manifestations occultes
 * (occultiste) et imprégnations (artificier) : le cadre doré, son (ses)
 * compteur(s), la rangée « nom repliable · raisons de verrouillage · action ».
 * Même vocabulaire visuel pour les deux : orange = règle (prérequis, plafond),
 * or = magie.
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';

/** Une sélection du catalogue à bornes (manifestation occulte, imprégnation). */
export type CatalogPick = { id: string; name: string; description: string };

export function PicksSection({
  title,
  counters,
  notice,
  children,
}: {
  title: string;
  /** Compteur(s) « n/max » de l'en-tête — chaque span porte son repère de visite. */
  counters: ReactNode;
  /** Bandeau d'alerte sous l'en-tête (plafond atteint…) — null = rien. */
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gold-300 overflow-hidden mt-3">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-gold-50 px-3 py-2">
        <h4 className="text-sm font-semibold text-ink-800">{title}</h4>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold tabular-nums text-gold-700">
          {counters}
        </span>
      </div>
      {notice && (
        <p className="px-3 py-2 text-xs text-orange-700 bg-orange-50 border-t border-orange-200">
          {notice}
        </p>
      )}
      <div className="divide-y divide-parchment-100">{children}</div>
    </div>
  );
}

export function PicksRow({
  name,
  expanded,
  onToggle,
  badges,
  action,
  subline,
  detail,
}: {
  name: string;
  expanded: boolean;
  onToggle: () => void;
  /** Raisons de verrouillage, compte de répétition… */
  badges?: ReactNode;
  /** Bouton d'ajout, état « ajouté »… */
  action?: ReactNode;
  /** Ligne secondaire toujours visible (l'objet imprégné en place) — garde
   *  la rangée lisible sur mobile : le nom garde sa place. */
  subline?: ReactNode;
  /** Prose repliée (rendue avec les modèles du personnage par l'appelant). */
  detail?: ReactNode;
}) {
  return (
    <div className="bg-parchment-50/60">
      {/* Le nom garde SA place (6 rem au moins) ; les actions, groupées à
          droite, passent SOUS lui quand elles ne tiennent plus à côté. Deux
          boutons (« Imprégner… » + « ＋ Ajouter », deux « Plafond ») écrasaient
          le nom à quelques lettres sur un petit téléphone. */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-2 flex-1 min-w-[6rem] min-h-11 text-left"
          aria-expanded={expanded}
        >
          <span className="text-sm font-medium text-ink-800 truncate">{name}</span>
          {badges}
        </button>
        {action && (
          <span className="ml-auto flex flex-wrap items-center justify-end gap-2">{action}</span>
        )}
      </div>
      {subline && <div className="px-3 pb-2 -mt-1 text-xs">{subline}</div>}
      {expanded && detail && (
        <p className="text-xs text-ink-600 px-3 pb-2.5 leading-relaxed whitespace-pre-line">
          {detail}
        </p>
      )}
    </div>
  );
}

/** Raison de verrouillage — orange règle, le détail en info-bulle. */
export function LockBadge({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <span className="text-[10px] text-orange-700 shrink-0 font-medium" title={title}>
      {children}
    </span>
  );
}

export function AddedTag() {
  const { t } = useTranslation();
  return (
    <span className="text-xs text-green-700 font-semibold shrink-0 inline-flex items-center gap-0.5">
      <Glyph name="check" /> {t('traits.ajoute')}
    </span>
  );
}

/** Bouton d'ajout d'une sélection bornée : libre (or), verrouillé (cadenas),
 *  plafond atteint (contourné, « Plafond » en clair — court : le nom de la
 *  rangée garde sa place à 320 px). La raison se LIT sur le bouton : une
 *  info-bulle ne se lit pas au doigt, et un « ＋ » grisé sans mot passait pour
 *  un bouton mort — un artificier au plafond de ses imprégnations connues
 *  croyait ne pas pouvoir apprendre Réplique d'objet magique deux fois (#400).
 *  Verrouillé comme plafonné se dessinent en FILET, sans remplissage : un bloc
 *  plein a le poids d'une action, et une rangée bloquée n'en est pas une. */
export function PickButton({
  locked,
  lockTitle,
  lockedAriaLabel,
  atCap,
  capTitle,
  busy,
  onAdd,
  addTitle,
  addAriaLabel,
}: {
  locked: boolean;
  lockTitle: string;
  lockedAriaLabel: string;
  atCap: boolean;
  capTitle: string;
  busy: boolean;
  onAdd: () => void;
  addTitle: string;
  addAriaLabel: string;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onAdd}
      disabled={locked || atCap || busy}
      className={`text-xs px-3 min-h-[44px] rounded-lg shrink-0 transition-colors ${
        locked || atCap
          ? 'border border-parchment-300 bg-transparent text-ink-400 cursor-not-allowed'
          : 'bg-gold-500 text-on-gold hover:bg-gold-600 disabled:opacity-50'
      }`}
      title={locked ? lockTitle : atCap ? capTitle : addTitle}
      aria-label={locked ? lockedAriaLabel : atCap ? capTitle : addAriaLabel}
    >
      {busy ? (
        '…'
      ) : locked ? (
        <Glyph name="lock" />
      ) : atCap ? (
        t('traits.selection.plafond.atteint')
      ) : (
        t('traits.ajouter')
      )}
    </button>
  );
}
