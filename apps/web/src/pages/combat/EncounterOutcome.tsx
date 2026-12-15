/**
 * L'ISSUE DU COMBAT — comment une rencontre s'est terminée, vue du groupe
 * (du triomphe au désastre : l'ordre de COMBAT_OUTCOMES fait foi). Trois
 * pièces, un seul dialecte — la marque imprimée en encre, jamais une couleur
 * de règle (le sang reste à « Tour suivant », derrière le rideau) :
 *  - CombatOutcomeModal : la feuille de choix du MD. À la clôture ('end'), un
 *    tap CLOS le combat avec cette issue — statut et issue d'UNE requête, un
 *    seul événement ; « Terminer sans préciser » clôt sans issue ; fermer
 *    (✕, Échap) laisse le combat en cours. En correction ('edit'), un tap
 *    RETOUCHE l'issue d'un combat terminé, « Effacer l'issue » la retire.
 *  - OutcomePill : la marque sur la scène d'un combat terminé, sous
 *    « Terminée · tour N » — pour le MD la pastille EST le contrôle ; le
 *    joueur la lit.
 *  - endedMeta : la ligne du registre — l'historique des combats du groupe.
 */
import type { CombatOutcome, EncounterSummary } from '@table-sync/shared';
import { COMBAT_OUTCOMES } from '@table-sync/shared';
import type { TFunction } from 'i18next';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { combatOutcomeLabel } from '../../combatDisplay';
import { Glyph } from '../../components/Glyph';
import { Modal } from '../../components/ui';
import { formatCreated } from '../../utils';

type OutcomeEncounter = Pick<EncounterSummary, 'name' | 'round' | 'outcome'>;

export function CombatOutcomeModal({
  mode,
  encounter,
  busy,
  onPick,
  onClose,
}: {
  mode: 'end' | 'edit';
  encounter: OutcomeEncounter;
  busy: boolean;
  /** L'issue choisie ; `null` = clôturer sans issue ('end') ou effacer l'issue ('edit'). */
  onPick: (outcome: CombatOutcome | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const editing = mode === 'edit';
  // En clôture, aucune tuile n'est « pressée » : le tap est l'action.
  const current = editing ? (encounter.outcome ?? null) : null;
  const focusedTile = useRef<HTMLButtonElement>(null);

  // Le focus entre dans la feuille sur l'issue courante (ou la première). UN
  // TICK plus tard : l'effet du Modal mémorise le contrôle déclencheur au
  // moment de l'ouverture — se poser avant lui lui ferait perdre « Fin », et
  // la fermeture ne rendrait pas le focus.
  useEffect(() => {
    const id = window.setTimeout(() => focusedTile.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);

  const focusTarget = current ?? COMBAT_OUTCOMES[0];

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('combat.issue.modifier') : t('combat.issue.titre')}
    >
      <p className="mb-4 text-sm text-ink-500">
        <span className="font-display text-base font-semibold text-ink-900">{encounter.name}</span>
        {` · ${t('combat.tour', { round: encounter.round })}`}
      </p>
      <div role="group" aria-label={t('combat.issue.choisir')} className="grid grid-cols-2 gap-2">
        {COMBAT_OUTCOMES.map((outcome) => {
          const selected = current === outcome;
          return (
            <button
              key={outcome}
              ref={outcome === focusTarget ? focusedTile : undefined}
              type="button"
              onClick={() => onPick(outcome)}
              disabled={busy}
              aria-pressed={editing ? selected : undefined}
              className={`min-h-16 rounded-xl border px-3 py-2.5 text-left transition-colors active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
                selected
                  ? 'border-ink-800 bg-ink-800 text-parchment-50'
                  : 'border-parchment-300 bg-parchment-100 text-ink-900 hover:bg-parchment-200'
              }`}
            >
              <span className="block text-sm font-semibold">{combatOutcomeLabel(outcome, t)}</span>
              <span
                className={`mt-0.5 block text-xs ${selected ? 'text-parchment-300' : 'text-ink-400'}`}
              >
                {t(`combat.issue.${outcome}.aide`)}
              </span>
            </button>
          );
        })}
      </div>
      {!(editing && current === null) && (
        <button
          type="button"
          onClick={() => onPick(null)}
          disabled={busy}
          className="btn-ghost mt-4 min-h-11 w-full"
        >
          {editing ? t('combat.issue.effacer') : t('combat.issue.terminer.sans.preciser')}
        </button>
      )}
    </Modal>
  );
}

export function OutcomePill({
  outcome,
  editable = false,
  onEdit,
}: {
  outcome: CombatOutcome | null;
  /** MD : la pastille est le contrôle — un tap ouvre la feuille de correction. */
  editable?: boolean;
  onEdit?: () => void;
}) {
  const { t } = useTranslation();
  if (outcome === null) {
    // Sans issue, seul le MD voit une porte : le joueur n'a rien à lire.
    if (!editable) return null;
    return (
      <button
        type="button"
        onClick={onEdit}
        aria-label={t('combat.issue.renseigner.aide')}
        title={t('combat.issue.renseigner.aide')}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-parchment-300 px-4 font-sans text-xs font-medium text-ink-500 transition-colors hover:border-ink-300 hover:text-ink-700"
      >
        <span aria-hidden="true">
          <Glyph name="edit" />
        </span>
        {t('combat.issue.renseigner')}
      </button>
    );
  }
  const label = combatOutcomeLabel(outcome, t);
  if (!editable) {
    return (
      <span className="inline-flex min-h-11 items-center rounded-full bg-ink-100 px-4 font-sans text-xs font-medium text-ink-700">
        {label}
      </span>
    );
  }
  const hint = t('combat.issue.modifier.aide', { outcome: label });
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={hint}
      title={hint}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink-100 px-4 font-sans text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-300/50"
    >
      <span aria-hidden="true">
        <Glyph name="edit" />
      </span>
      {label}
    </button>
  );
}

/**
 * La ligne du registre pour un combat terminé : « Terminée · Victoire épique ·
 * tour 7 · créée déc. 2026 » — sans l'issue quand le MD ne l'a pas renseignée.
 */
export function endedMeta(
  enc: Pick<EncounterSummary, 'round' | 'outcome' | 'createdAt'>,
  t: TFunction,
): string {
  const created = formatCreated(enc.createdAt, t('combat.creee'));
  if (!enc.outcome) return t('combat.terminee.tour.created', { round: enc.round, created });
  return t('combat.terminee.issue.tour.created', {
    outcome: combatOutcomeLabel(enc.outcome, t),
    round: enc.round,
    created,
  });
}
