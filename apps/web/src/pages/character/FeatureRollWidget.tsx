/**
 * Capacité à table aléatoire (Élixir expérimental de l'alchimiste) : le bouton
 * « lancer le dé », la face tirée et sa ligne, puis la table ENTIERE en
 * lecture — repliée sur la carte du trait, dépliée dans la feuille de Survie
 * (`tableOpen`). Les lignes FR viennent du catalogue partagé, leur traduction
 * EN du catalogue i18n (ROLL_TABLE_KEYS) — même texte aux deux langues.
 */
import {
  abilityModifier,
  type Character,
  formatModifier,
  renderFeatureTemplate,
} from '@table-sync/shared';
import { type FeatureRollTable, rollFeatureTable } from '@table-sync/shared/classFeatures';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';
import { ROLL_TABLE_KEYS } from '../CharacterFeaturesTab-lib';

export function FeatureRollWidget({
  catalogId,
  table,
  character,
  tableOpen = false,
}: {
  catalogId: string;
  table: FeatureRollTable;
  character: Character;
  /** La table se lit dépliée (feuille de Survie) ; repliée, elle s'ouvre d'un appui. */
  tableOpen?: boolean;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{ roll: number; text: string } | null>(null);
  const key = ROLL_TABLE_KEYS[catalogId];

  // La ligne soignée porte le modificateur d'Intelligence du personnage.
  const rowText = (n: number, fallback: string): string =>
    renderFeatureTemplate(
      key
        ? t(`${key}.${n}`, {
            bonus: formatModifier(abilityModifier(character.intelligence ?? 10)),
          })
        : fallback,
      character,
    );

  const roll = () => {
    const drawn = rollFeatureTable(table);
    setResult({ roll: drawn.roll, text: drawn.text });
  };

  return (
    <div className="bg-parchment-50 rounded-lg p-2 space-y-1.5">
      <button
        type="button"
        onClick={roll}
        className="inline-flex items-center gap-1.5 text-xs px-3 min-h-[36px] rounded-lg bg-gold-500 text-white hover:bg-gold-600 font-semibold transition-colors"
      >
        <Glyph name="dice" />{' '}
        {result
          ? t('traits.lancer.relancer', { die: table.die })
          : t('traits.lancer.die', { die: table.die })}
      </button>
      {result && (
        <p className="text-sm text-ink-800" aria-live="polite">
          <span className="font-bold tabular-nums text-blood-700">{result.roll}</span> —{' '}
          {rowText(result.roll, result.text)}
        </p>
      )}
      <details open={tableOpen} className="group">
        <summary className="cursor-pointer select-none min-h-[36px] flex items-center gap-1.5 text-xs font-medium text-ink-700">
          <span
            className="text-ink-400 transition-transform group-open:rotate-90 motion-reduce:transition-none"
            aria-hidden="true"
          >
            ▸
          </span>
          {t('traits.lancer.table', { die: table.die })}
        </summary>
        <ol className="mt-1 pl-5 list-decimal space-y-0.5 text-xs leading-relaxed text-ink-700">
          {table.rows.map((row, i) => (
            <li
              key={i}
              className={result?.roll === i + 1 ? 'font-semibold text-ink-900' : undefined}
            >
              {rowText(i + 1, row)}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
