/**
 * Panneau « Ressources » de Survie — les traits à compteur, par catégorie, et
 * sous chacun de ceux qui portent une réserve partagée (Conduit divin, ki,
 * points de sorcellerie…), ses utilisations. Un appui sur une utilisation
 * qui a un texte — ou sur le titre d'un compteur qui en a un — ouvre sa
 * description en feuille, sans quitter l'onglet.
 *
 * Sorti de SurvivalPanel.tsx (ratchet de taille R1) avec son chargement : le
 * panneau dépend désormais aussi des traits SANS compteur (les utilisations),
 * il suit donc les changements de traits venus d'ailleurs.
 */
import type { Character, CharacterFeature } from '@table-sync/shared';
import { renderFeatureTemplate } from '@table-sync/shared';
import {
  classFeatureOwnerLevel,
  effectiveFeatureReset,
  findClassFeature,
  groupFeaturePools,
} from '@table-sync/shared/classFeatures';
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { TraitDetailSheet, type TraitDetailPool } from '../../components/TraitDetailSheet';
import { Panel, StepButton } from '../../components/ui';
import { useOwnEchoGuard, useResyncOnReconnect, useSyncEvent } from '../../sync';
import { featDesc, featName, useEnFeatureNames } from '../CharacterFeaturesTab-lib';
import { FeatureRollWidget } from './FeatureRollWidget';

const NO_USES: CharacterFeature[] = [];

interface ResourceFeatureSources {
  charId: number;
  character: Character;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
}

/** Traits à compteur + regroupement des ressources partagées + le pas d'un pips. */
export function useResourceFeatures({
  charId,
  character,
  markLocalMutation,
  onSaved,
  onError,
}: ResourceFeatureSources) {
  const { t } = useTranslation();
  const ownEcho = useOwnEchoGuard();
  // Traits avec compteur, quelle que soit leur catégorie — la modale Traits sait
  // en poser sur toutes, Survie les affiche toutes.
  const [resourceFeatures, setResourceFeatures] = useState<CharacterFeature[]>([]);
  // Ressource partagée : par id de la ligne qui PORTE un compteur, les traits
  // qui le dépensent (catalogue `pool` ou rattachement manuel du joueur).
  const [poolUses, setPoolUses] = useState<ReadonlyMap<number, CharacterFeature[]>>(
    () => new Map(),
  );

  const loadResourceFeatures = useCallback(() => {
    let cancelled = false;
    api
      .get(`/api/characters/${charId}/features`)
      .then((res) => {
        if (cancelled) return;
        const all: CharacterFeature[] = res.data?.features ?? [];
        setResourceFeatures(all.filter((f) => f.counterMax && f.counterMax > 0));
        setPoolUses(groupFeaturePools(all));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [charId]);
  useEffect(() => {
    // Note de dépendances : refetch délibéré après un changement de dés/PV/
    // niveau — le refetch POST-repos, lui, est explicite dans doRest (un repos
    // peut ne toucher AUCUNE de ces valeurs : court sans dé dépensé, long à PV
    // pleins et dés à 0 — #166).
    return loadResourceFeatures();
  }, [loadResourceFeatures, character.hitDiceUsed, character.currentHp, character.level]);

  // Les traits changent aussi ailleurs (onglet Traits, autre écran, le MD) :
  // nos propres écritures reviennent en écho (suppression d'écho serveur) —
  // tamponnées, elles ne rechargent pas deux fois.
  useSyncEvent(
    (event) => {
      if (event.type === 'character:change' && event.characterId === charId) {
        if (!ownEcho.isOwnEcho(event)) loadResourceFeatures();
      }
    },
    [charId, ownEcho],
  );
  // Rattrapage de reconnexion : état local — les événements manqués ne sont pas rejoués.
  useResyncOnReconnect(() => {
    loadResourceFeatures();
  });

  // --- Pips d'une ressource de classe (même UX que la forme sauvage) ---
  const stepResource = async (feature: CharacterFeature, value: number) => {
    const max = feature.counterMax ?? 0;
    const current = feature.counterCurrent ?? max;
    if (value === current || value < 0 || value > max) return;
    ownEcho.stamp();
    markLocalMutation();
    try {
      await api.patch(`/api/character-features/${feature.id}`, { counterCurrent: value });
      setResourceFeatures((prev) =>
        prev.map((f) => (f.id === feature.id ? { ...f, counterCurrent: value } : f)),
      );
      await onSaved();
    } catch {
      onError(t('survie.erreur.de.mise.a.jour'));
    }
  };
  /** Écriture locale d'un compteur (la Rage pose sa charge elle-même avant l'état). */
  const setCounter = useCallback((featureId: number, value: number) => {
    setResourceFeatures((prev) =>
      prev.map((f) => (f.id === featureId ? { ...f, counterCurrent: value } : f)),
    );
  }, []);

  return {
    resourceFeatures,
    poolUses,
    reload: loadResourceFeatures,
    stepResource,
    setCounter,
    ownEcho,
  };
}

/**
 * Libellé court d'une utilisation : les options du catalogue répètent le nom
 * de leur compteur (« Conduit divin : radiance de l'aube », « Channel
 * Divinity: Radiance of the Dawn ») — sous le compteur, le préfixe est
 * redondant. Nuancé par le nom affiché du porteur : un porteur renommé par le
 * joueur ne retire rien. Seule en tête de rangée, l'option reprend sa
 * majuscule (le catalogue la écrit en minuscule après les deux-points).
 */
function shortUseTitle(useTitle: string, ownerTitle: string | null): string {
  if (!ownerTitle) return useTitle;
  const escaped = ownerTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const short = useTitle.replace(new RegExp(`^${escaped}\\s*:\\s*`), '');
  if (short === useTitle || short === '') return useTitle;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

interface SurvivalResourcesProps {
  character: Character;
  canEdit: boolean;
  resourceFeatures: CharacterFeature[];
  poolUses: ReadonlyMap<number, CharacterFeature[]>;
  onStep: (feature: CharacterFeature, value: number) => void;
  /** Issue #189 : la rangée Rage porte le bouton d'état. */
  rage: {
    feature: CharacterFeature | undefined;
    busy: boolean;
    canEnter: boolean;
    onToggle: () => void;
  };
}

export function SurvivalResources({
  character,
  canEdit,
  resourceFeatures,
  poolUses,
  onStep,
  rage,
}: SurvivalResourcesProps) {
  const { t } = useTranslation();
  // Affichage EN : noms et textes du catalogue depuis la table anglaise.
  useEnFeatureNames();
  // Trait lu en feuille : une utilisation (avec la ligne de son compteur) ou un compteur lui-même.
  const [reading, setReading] = useState<{
    feature: CharacterFeature;
    ownerId: number | null;
  } | null>(null);
  // L'appui qui ouvre la feuille : le focus lui revient à la fermeture
  // (BottomSheet ne restaure pas le focus, Modal le fait).
  const readingTrigger = useRef<HTMLElement | null>(null);
  const closeReading = () => {
    setReading(null);
    readingTrigger.current?.focus();
  };

  /** Recharge effective : choix du joueur, sinon règle SRD au niveau de la classe qui accorde. */
  const rechargeTitleOf = (feature: CharacterFeature): string => {
    const eff = effectiveFeatureReset(
      feature,
      classFeatureOwnerLevel(feature.catalogId, character),
    );
    return eff === 'short'
      ? t('survie.rechargement.repos.court.ou.long')
      : eff === 'long'
        ? t('survie.rechargement.repos.long')
        : t('survie.rechargement.manuel');
  };

  // --- Contexte de la feuille ouverte ---
  const readingOwner = reading
    ? (resourceFeatures.find((f) => f.id === reading.ownerId) ??
      // Lu depuis le titre de son propre compteur : la feuille épingle ce compteur.
      (reading.feature.counterMax && reading.feature.counterMax > 0 ? reading.feature : null))
    : null;
  let readingPool: TraitDetailPool | null = null;
  if (reading && readingOwner) {
    const max = readingOwner.counterMax ?? 0;
    const isPvPool = readingOwner.catalogId
      ? findClassFeature(readingOwner.catalogId)?.resource?.unit === 'PV'
      : false;
    const isSelf = reading.feature.id === readingOwner.id;
    const ownerTitle = featName(readingOwner);
    readingPool = {
      count: `${readingOwner.counterCurrent ?? max} / ${max}${isPvPool ? t('survie.pv.unite') : ''}`,
      recharge: rechargeTitleOf(readingOwner),
      isPvPool,
      chip: isSelf
        ? null
        : {
            title: ownerTitle,
            tooltip: t('survie.ressource.puise.dans', { pool_title: ownerTitle }),
          },
    };
  }
  // Toujours un texte : on n'ouvre que ce qui en a un (compteur comme utilisation).
  const readingDescription = reading
    ? renderFeatureTemplate(featDesc(reading.feature) ?? '', character)
    : '';

  // Capacité à table aléatoire (Élixir expérimental) : la feuille montre sa table
  // entière et le dé s'y lance — relire « ce que donne un 4 » sans quitter Survie.
  const readingTable = reading?.feature.catalogId
    ? (findClassFeature(reading.feature.catalogId)?.rollTable ?? null)
    : null;

  if (resourceFeatures.length === 0) return null;

  const openReading =
    (feature: CharacterFeature, ownerId: number | null) => (e: MouseEvent<HTMLButtonElement>) => {
      readingTrigger.current = e.currentTarget;
      setReading({ feature, ownerId });
    };

  // Sections par catégorie, ordre fixe — aucune section vide rendue.
  // Mono-classe avec ressources : une seule section « Classe », le panneau
  // reste visuellement celui d'avant (titre élargi à part).
  const ORDER: Array<{ key: string; label: string }> = [
    { key: 'class', label: t('survie.ressources.classe') },
    { key: 'racial', label: t('survie.ressources.race') },
    { key: 'background', label: t('survie.ressources.historique') },
    { key: 'feat', label: t('survie.ressources.dons') },
    { key: 'custom', label: t('survie.ressources.personnalise') },
  ];

  const renderRow = (feature: CharacterFeature) => {
    const def = feature.catalogId ? findClassFeature(feature.catalogId) : null;
    const max = feature.counterMax ?? 0;
    const current = feature.counterCurrent ?? max;
    const isPool = def?.resource?.unit === 'PV';
    const isRageRow = feature.id === rage.feature?.id;
    const resetTitle = rechargeTitleOf(feature);
    const title = featName(feature);
    const uses = poolUses.get(feature.id) ?? NO_USES;
    const captionId = `survie-pool-${feature.id}`;
    return (
      <div key={feature.id} className={uses.length > 0 ? 'pb-1' : undefined}>
        <div className="flex items-center justify-between gap-2 bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200">
          <span className="text-sm font-medium text-ink-800 truncate flex items-center gap-1.5">
            {isPool ? <Glyph name="heart" /> : <Glyph name="spark" />}{' '}
            {featDesc(feature) ? (
              <button
                type="button"
                onClick={openReading(feature, null)}
                aria-label={t('survie.ressource.lire.title', { feature_title: title })}
                className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg text-left transition-colors hover:text-ink-900 motion-reduce:transition-none"
              >
                <span className="truncate">{title}</span>
                <span className="shrink-0 text-ink-400" aria-hidden="true">
                  ›
                </span>
              </button>
            ) : (
              title
            )}
            {isRageRow && character.raging && (
              <span className="text-xs font-bold text-blood-700">
                <Glyph name="fire" />
              </span>
            )}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            {isRageRow && canEdit && (
              <button
                type="button"
                onClick={rage.onToggle}
                disabled={rage.busy || (character.raging ? false : !rage.canEnter)}
                title={
                  character.raging ? t('survie.rage.rompre.title') : t('survie.rage.entrer.title')
                }
                aria-label={
                  character.raging ? t('survie.rage.rompre.title') : t('survie.rage.entrer.title')
                }
                className={`inline-flex items-center px-2.5 min-h-11 rounded-lg text-xs font-semibold border transition-colors ${
                  character.raging
                    ? 'bg-blood-700 border-blood-800 text-parchment-50'
                    : 'bg-parchment-100 border-parchment-300 text-ink-700 hover:border-blood-400'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {character.raging ? (
                  t('survie.rage.rompre')
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Glyph name="fire" className="text-blood-700" /> {t('survie.rage.entrer')}
                  </span>
                )}
              </button>
            )}
            <StepButton
              onClick={() => onStep(feature, current - 1)}
              disabled={current <= 0}
              label={t('survie.depenser.feature.title', {
                feature_title: title,
              })}
            >
              −
            </StepButton>
            <span className="text-sm font-bold tabular-nums text-ink-800 min-w-10 text-center">
              {current}
              <span className="text-ink-400 font-normal">
                {' '}
                / {max}
                {isPool ? t('survie.pv.unite') : ''}
              </span>
            </span>
            <StepButton
              onClick={() => onStep(feature, current + 1)}
              disabled={current >= max}
              label={t('survie.recuperer.feature.title', {
                feature_title: title,
              })}
              title={resetTitle}
            >
              +
            </StepButton>
          </span>
        </div>
        {uses.length > 0 && (
          // Largeur d'un texte à lire : sur un écran large, la flèche reste
          // auprès de son libellé au lieu de courir au bord du panneau.
          <div className="max-w-prose">
            <p
              id={captionId}
              className="px-3 pt-1.5 pb-0.5 text-xs font-semibold uppercase tracking-wide text-ink-400"
            >
              {t('survie.ressources.utilisations', { count: uses.length })}
            </p>
            <ul aria-labelledby={captionId} className="divide-y divide-parchment-200">
              {uses.map((use) => {
                const label = (
                  <>
                    <Glyph name="spark-outline" className="shrink-0 text-gold-600" />
                    <span className="min-w-0 flex-1 leading-snug">
                      {shortUseTitle(featName(use), title)}
                    </span>
                  </>
                );
                return (
                  <li key={use.id}>
                    {featDesc(use) ? (
                      <button
                        type="button"
                        onClick={openReading(use, feature.id)}
                        aria-label={t('survie.ressource.lire.title', {
                          feature_title: featName(use),
                        })}
                        className="flex w-full min-h-11 items-center gap-2 px-3 text-left text-sm text-ink-700 transition-colors hover:bg-parchment-100 hover:text-ink-900 active:bg-parchment-200 motion-reduce:transition-none"
                      >
                        {label}
                        <span className="shrink-0 text-ink-400" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    ) : (
                      // Sans texte, l'utilisation se liste mais ne s'ouvre pas —
                      // même règle que le titre d'un compteur.
                      <div className="flex min-h-11 items-center gap-2 px-3 text-sm text-ink-700">
                        {label}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    );
  };

  return (
    <Panel
      title={
        <>
          <Glyph name="spark" /> {t('survie.ressources')}
        </>
      }
      tuto="survie-ressources"
    >
      <div className="space-y-3">
        {ORDER.map(({ key, label }) => {
          const rows = resourceFeatures.filter((f) => (f.category ?? 'custom') === key);
          if (rows.length === 0) return null;
          return (
            <div key={key} className="space-y-1.5">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                {label}
              </h4>
              {rows.map(renderRow)}
            </div>
          );
        })}
      </div>
      <TraitDetailSheet
        open={reading !== null}
        title={
          reading
            ? shortUseTitle(featName(reading.feature), readingOwner ? featName(readingOwner) : null)
            : ''
        }
        pool={readingPool}
        description={readingDescription}
        onClose={closeReading}
      >
        {reading && readingTable && reading.feature.catalogId && (
          <FeatureRollWidget
            catalogId={reading.feature.catalogId}
            table={readingTable}
            character={character}
            tableOpen
          />
        )}
      </TraitDetailSheet>
    </Panel>
  );
}
