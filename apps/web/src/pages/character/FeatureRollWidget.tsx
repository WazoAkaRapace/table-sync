/**
 * Bouton « lancer le dé » d'une capacité à table aléatoire (Élixir
 * expérimental de l'alchimiste) : la face tirée et sa ligne, rendue avec les
 * modèles du personnage. Les lignes FR viennent du catalogue partagé, leur
 * traduction EN du catalogue i18n (ROLL_TABLE_KEYS) — même texte aux deux langues.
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
}: {
  catalogId: string;
  table: FeatureRollTable;
  character: Character;
}) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{ roll: number; text: string } | null>(null);
  const key = ROLL_TABLE_KEYS[catalogId];

  const roll = () => {
    const drawn = rollFeatureTable(table);
    // La ligne soignée porte le modificateur d'Intelligence du personnage.
    setResult({
      roll: drawn.roll,
      text: key
        ? t(`${key}.${drawn.roll}`, {
            bonus: formatModifier(abilityModifier(character.intelligence ?? 10)),
          })
        : drawn.text,
    });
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
          {renderFeatureTemplate(result.text, character)}
        </p>
      )}
    </div>
  );
}
