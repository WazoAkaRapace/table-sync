/**
 * « Masquer le nom aux joueurs » — la case du modal d'ajout, partagée par les
 * monstres et les participants sans bloc (l'idiome d'encre du registre :
 * une case cochée est un état imprimé, jamais du sang).
 */

import { useTranslation } from 'react-i18next';

export default function MaskNameToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <label
      className={`flex cursor-pointer select-none items-start gap-3 rounded-lg border p-3 transition-colors ${
        checked
          ? 'border-ink-400 bg-ink-100/70'
          : 'border-parchment-200 hover:border-ink-300 hover:bg-parchment-100'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 w-4 h-4 accent-ink-600"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink-800">
          {t('ajmonstre.masquer.le.nom')}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-ink-400">
          {t('ajmonstre.masquer.le.nom.aide')}
        </span>
      </span>
    </label>
  );
}
