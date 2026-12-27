// déplacement pur depuis CharacterFeaturesTab.tsx (ratchet R1) — la carte
// d'un trait : rendu, compteur de charges, table aléatoire, badge de
// recharge effective, ressources partagées et pastille de catégorie.
import {
  type Character,
  type CharacterFeature,
  type FeatureCategory,
  renderFeatureTemplate,
} from '@table-sync/shared';
import { effectiveFeatureReset, findClassFeature } from '@table-sync/shared/classFeatures';
import { Glyph } from '../components/Glyph';
import { useTranslation } from 'react-i18next';
import { SortableCard } from '../components/SortableGrid';
import { Chip, ConfirmButton } from '../components/ui';
import { featureCategoryLabel } from '../i18n/labels';
import { featDesc, featName } from './CharacterFeaturesTab-lib';
import { FeatureRollWidget } from './character/FeatureRollWidget';

interface FeatureCardProps {
  feature: CharacterFeature;
  character: Character;
  /** Nombre d'items de la section de catégorie (> 1 ⇒ poignée de réordre). */
  groupCount: number;
  poolOwnerOf: Map<number, CharacterFeature>;
  poolUses: Map<number, CharacterFeature[]>;
  ownerLevelOf: (catalogId: string | null | undefined) => number;
  openEdit: (feature: CharacterFeature) => void;
  remove: (id: number) => void;
  adjustCounter: (feature: CharacterFeature, delta: number) => void;
}

const CATEGORY_COLORS: Record<FeatureCategory, string> = {
  class: 'bg-blood-50 text-blood-500 border-blood-200',
  racial: 'bg-green-50 text-green-700 border-green-200',
  background: 'bg-blue-50 text-blue-700 border-blue-200',
  feat: 'bg-purple-50 text-purple-700 border-purple-200',
  custom: 'bg-parchment-100 text-ink-600 border-parchment-300',
};

export function FeatureCard({
  feature,
  character,
  groupCount,
  poolOwnerOf,
  poolUses,
  ownerLevelOf,
  openEdit,
  remove,
  adjustCounter,
}: FeatureCardProps) {
  const { t } = useTranslation();
  const rendered = featDesc(feature)
    ? renderFeatureTemplate(featDesc(feature) as string, character)
    : null;
  const rollTable = feature.catalogId ? findClassFeature(feature.catalogId)?.rollTable : undefined;
  return (
    <SortableCard
      key={feature.id}
      id={feature.id}
      label={t('traits.deplacer.featname.feature', {
        featName: featName(feature),
      })}
    >
      {(handle, isDragging) => (
        <div className={`card p-4 flex flex-col gap-2 ${isDragging ? 'card-dragging' : ''}`}>
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-display font-semibold text-ink-800">{featName(feature)}</h3>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => openEdit(feature)}
                className="text-ink-400 hover:text-blood-500 text-sm p-1"
                aria-label={t('traits.modifier.featname.feature', {
                  featName: featName(feature),
                })}
              >
                <Glyph name="edit" />
              </button>
              <ConfirmButton
                onConfirm={() => remove(feature.id)}
                className="text-ink-400 hover:text-red-700 text-sm p-1 rounded-full transition-colors"
                armedClassName="bg-red-600 hover:brightness-90 text-white! px-2.5 py-1 font-semibold"
                title={t('traits.supprimer.featname.feature', {
                  featName: featName(feature),
                })}
                ariaLabel={t('traits.supprimer.featname.feature', {
                  featName: featName(feature),
                })}
                confirmChildren={t('traits.supprimer')}
              >
                ×
              </ConfirmButton>
              {groupCount > 1 && handle}
            </div>
          </div>
          {rendered && <p className="text-sm text-ink-600 whitespace-pre-line">{rendered}</p>}

          {/* Charge counter widget */}
          {feature.counterMax &&
            feature.counterMax > 0 &&
            (() => {
              const max = feature.counterMax;
              const current = feature.counterCurrent ?? max;
              const pct = Math.round((current / max) * 100);
              const barColor =
                current === 0 ? 'bg-red-500' : pct <= 50 ? 'bg-yellow-500' : 'bg-green-500';
              return (
                <div className="flex items-center gap-2 bg-parchment-50 rounded-lg p-2">
                  <button
                    type="button"
                    onClick={() => adjustCounter(feature, -1)}
                    disabled={current <= 0}
                    className="w-7 h-7 rounded-md bg-parchment-200 hover:bg-parchment-300 disabled:opacity-30 text-sm font-medium flex items-center justify-center shrink-0"
                    aria-label={t('traits.diminuer')}
                  >
                    −
                  </button>
                  <span className="text-sm font-bold text-ink-800 tabular-nums">
                    {current}
                    <span className="text-ink-400 font-normal"> / {max}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => adjustCounter(feature, 1)}
                    disabled={current >= max}
                    className="w-7 h-7 rounded-md bg-parchment-200 hover:bg-parchment-300 disabled:opacity-30 text-sm font-medium flex items-center justify-center shrink-0"
                    aria-label={t('traits.augmenter')}
                  >
                    +
                  </button>
                  <div
                    className="flex-1 h-2 bg-parchment-200 rounded-full overflow-hidden"
                    role="progressbar"
                    aria-valuenow={current}
                    aria-valuemin={0}
                    aria-valuemax={max}
                    aria-valuetext={`${current} / ${max}`}
                  >
                    <div
                      className={`h-full ${barColor} transition-all rounded-full`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

          {/* Table aléatoire (Élixir expérimental) : le dé et sa ligne */}
          {rollTable && feature.catalogId && (
            <FeatureRollWidget
              catalogId={feature.catalogId}
              table={rollTable}
              character={character}
            />
          )}

          {/* Badge de recharge effective : choix du joueur, sinon règle SRD du catalogue */}
          {(feature.counterMax ?? 0) > 0 &&
            (() => {
              const eff = effectiveFeatureReset(feature, ownerLevelOf(feature.catalogId));
              if (eff !== 'short' && eff !== 'long') return null;
              return (
                <span
                  className="self-start text-[10px] px-2 py-0.5 rounded-full border bg-indigo-50 text-indigo-700 border-indigo-200"
                  title={
                    eff === 'short'
                      ? t('traits.se.recharge.apres.un.repos.court.ou.long')
                      : t('traits.se.recharge.apres.un.repos.long')
                  }
                >
                  ↻ {eff === 'short' ? t('traits.repos.court') : t('traits.repos.long')}
                </span>
              );
            })()}

          {/* Ressource partagée : ce trait puise dans un compteur… */}
          {poolOwnerOf.has(feature.id) && (
            <Chip
              tone="gold"
              soft
              className="self-start gap-1"
              title={t('traits.utilise.le.compteur.de', {
                pool_title: featName(poolOwnerOf.get(feature.id)!),
              })}
            >
              <Glyph name="link" /> {featName(poolOwnerOf.get(feature.id)!)}
            </Chip>
          )}
          {/* …ou ce compteur a des utilisations, listées sous lui dans Survie */}
          {(poolUses.get(feature.id)?.length ?? 0) > 0 && (
            <Chip tone="gold" soft className="self-start gap-1">
              <Glyph name="spark" />{' '}
              {t('traits.utilisations', {
                count: poolUses.get(feature.id)!.length,
              })}
            </Chip>
          )}
          <span
            className={`inline-block self-start text-[10px] px-2 py-0.5 rounded-full border ${CATEGORY_COLORS[feature.category]}`}
          >
            {featureCategoryLabel(feature.category)}
          </span>
        </div>
      )}
    </SortableCard>
  );
}
