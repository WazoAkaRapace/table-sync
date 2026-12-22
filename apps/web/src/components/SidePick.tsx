/**
 * Le choix de camp (« Camp : Allié | Ennemi ») des modals d'ajout — l'idiome
 * fieldset de chips `aria-pressed` du changeur de bourse, actif = encre
 * remplie (`bg-ink-800`, le sang est pris). Un camp est un ÉTAT posé une
 * fois, jamais une action : encre seulement.
 */

import type { CombatantSide } from '@table-sync/shared';
import { useTranslation } from 'react-i18next';

export default function SidePick({
  value,
  onChange,
}: {
  value: CombatantSide;
  onChange: (side: CombatantSide) => void;
}) {
  const { t } = useTranslation();
  const options: { value: CombatantSide; label: string; hint: string }[] = [
    { value: 'enemy', label: t('combat.cote.ennemi'), hint: t('combat.cote.ennemi.aide') },
    { value: 'ally', label: t('combat.cote.allie'), hint: t('combat.cote.allie.aide') },
  ];
  return (
    <div>
      <span className="label" id="combat-side-label">
        {t('combat.cote')}
      </span>
      <div
        role="group"
        aria-labelledby="combat-side-label"
        className="mt-1.5 grid grid-cols-2 gap-2"
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              aria-pressed={active}
              title={opt.hint}
              className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'border-ink-800 bg-ink-800 text-parchment-50'
                  : 'border-parchment-300 bg-parchment-100 text-ink-600 hover:border-ink-300 hover:bg-parchment-200/60'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
