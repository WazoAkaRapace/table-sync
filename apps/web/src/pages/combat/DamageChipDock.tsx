// La puce de dégâts — le jet en attente, armé puis posé sur une cible. Extrait
// de CombatPage.tsx à l'identique (ratchet R1 : la page ne regrandit jamais).

import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';

// ---------- The damage chip dock ----------

export default function DamageChipDock({
  chip,
  applyMode,
  onToggle,
  onToggleHalf,
  onCancel,
}: {
  chip: { value: number; source: string; half: boolean };
  applyMode: boolean;
  onToggle: () => void;
  onToggleHalf: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={`card p-2.5 ${applyMode ? 'ring-2 ring-blood-400' : ''}`} role="status">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          className={`flex min-h-[44px] items-center rounded-lg px-3 py-2 font-mono text-sm font-bold transition-all active:scale-95 ${
            applyMode
              ? 'bg-blood-600 text-white shadow-md'
              : 'bg-orange-100 text-orange-800 hover:bg-orange-200'
          }`}
          title={applyMode ? t('combat.annuler.echap') : t('combat.appliquer.a.une.cible')}
        >
          <span className="inline-flex items-center gap-1">
            <Glyph name="combat" />{' '}
            {t('combat.chip.degats', { n: Math.floor(chip.value * (chip.half ? 0.5 : 1)) })}
          </span>
          <span className="ml-1.5 font-sans text-xs font-normal opacity-75">{chip.source}</span>
        </button>
        <button
          type="button"
          onClick={onToggleHalf}
          className={`min-h-[44px] rounded-lg px-3 py-2 text-sm font-bold transition-colors ${
            chip.half
              ? 'bg-night-900 text-night-50'
              : 'bg-parchment-100 text-ink-600 hover:bg-parchment-200'
          }`}
          aria-pressed={chip.half}
          title={t('combat.demi.degats.resistance.sauvegarde.reussie')}
          aria-label={t('combat.demi.degats.resistance.sauvegarde.reussie')}
        >
          ½
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="btn-ghost min-h-[44px] min-w-[44px] p-2 text-sm text-ink-400 hover:text-ink-700"
          aria-label={t('combat.annuler.la.puce.de.degats')}
        >
          <Glyph name="close" />
        </button>
        <span className="ml-auto text-xs text-ink-500">
          {applyMode ? t('combat.touchez.une.cible') : t('combat.touchez.la.puce.puis.une.cible')}
        </span>
      </div>
    </div>
  );
}
