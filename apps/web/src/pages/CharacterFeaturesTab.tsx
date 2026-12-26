/**
 * Traits tab — free-form character features (class/racial/background/feat/custom)
 * with a {{template}} system that injects computed values from the character's stats.
 */

import {
  type Character,
  type CharacterFeature,
  classesOf,
  FEATURE_CATEGORY_LABELS_FR,
  type FeatureCategory,
  findClass,
  renderFeatureTemplate,
  TEMPLATE_VARIABLES,
} from '@table-sync/shared';
import {
  type ClassFeatureDef,
  effectiveFeatureReset,
  type FeatureResetType,
  findClassFeature,
  findClassFeatureClass,
  groupFeaturePools,
} from '@table-sync/shared/classFeatures';
import { Glyph } from '../components/Glyph';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { SortableCard, SortableGrid } from '../components/SortableGrid';
import { Chip, ConfirmButton, EmptyState, Modal } from '../components/ui';
import { featureCategoryLabel } from '../i18n/labels';
import { useOwnEchoGuard, useResyncOnReconnect, useSyncEvent } from '../sync';
import { CatalogCard } from './CharacterCatalogCard';
import {
  TEMPLATE_VAR_KEYS,
  featDesc,
  featName,
  useEnFeatureNames,
} from './CharacterFeaturesTab-lib';
import { FeatureRollWidget } from './character/FeatureRollWidget';
import { type CatalogPick } from './character/CatalogPicks';

interface Props {
  character: Character;
  charId: number;
  partyId?: string;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
}

const CATEGORY_COLORS: Record<FeatureCategory, string> = {
  class: 'bg-blood-50 text-blood-500 border-blood-200',
  racial: 'bg-green-50 text-green-700 border-green-200',
  background: 'bg-blue-50 text-blue-700 border-blue-200',
  feat: 'bg-purple-50 text-purple-700 border-purple-200',
  custom: 'bg-parchment-100 text-ink-600 border-parchment-300',
};

export default function CharacterFeaturesTab({
  character,
  charId,
  partyId,
  onSaved,
  onError,
}: Props) {
  useEnFeatureNames();
  const { t } = useTranslation();
  // Anti-double « propre écho » : nos écritures reviennent par WS (echo-exempt)
  // — l'onglet agissant recharge déjà localement, l'écho ne doit rien doubler.
  const ownEcho = useOwnEchoGuard();
  const [features, setFeatures] = useState<CharacterFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<CharacterFeature | null>(null);
  const [showTemplateHelp, setShowTemplateHelp] = useState(false);

  // Form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<FeatureCategory>('class');
  const [description, setDescription] = useState('');
  const [counterMax, setCounterMax] = useState('');
  const [resetShort, setResetShort] = useState(false);
  const [resetLong, setResetLong] = useState(false);
  // Ressource partagée : rattachement manuel à un compteur du personnage
  // ('' = aucun — le trait garde son propre compteur)
  const [poolOwnerId, setPoolOwnerId] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/api/characters/${charId}/features`);
      const data = res.data?.features ?? res.data ?? [];
      setFeatures(Array.isArray(data) ? data : []);
    } catch {
      setFeatures([]);
    } finally {
      setLoading(false);
    }
  }, [charId]);

  useEffect(() => {
    load();
  }, [load]);

  // Real-time sync
  const currentPartyId = partyId ? Number(partyId) : undefined;
  useSyncEvent(
    (event) => {
      if (
        event.type === 'character:change' &&
        event.characterId === charId &&
        !ownEcho.isOwnEcho(event)
      ) {
        load();
      }
    },
    [charId, currentPartyId],
  );

  // Rattrapage de reconnexion : onglet à état local — recharge silencieux
  // après un trou de connexion (les événements manqués ne sont pas rejoués).
  useResyncOnReconnect(() => void load());

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setCategory('class');
    setDescription('');
    setCounterMax('');
    setResetShort(false);
    setResetLong(false);
    setPoolOwnerId('');
    setShowTemplateHelp(false);
    setShowModal(true);
  };

  // Niveau de la classe qui accorde une capacité du catalogue (multiclassage :
  // chaque classe est évaluée à SON niveau — jamais le niveau total).
  const ownLines = classesOf(character);
  const ownerLevelOf = (catalogId: string | null | undefined): number => {
    const fallback = character.level ?? 1;
    if (!catalogId) return fallback;
    const owner = findClassFeatureClass(catalogId);
    if (!owner) return fallback;
    const line = ownLines.find((c) => findClass(c.classKey)?.name === owner);
    return line?.level ?? fallback;
  };

  const openEdit = (feature: CharacterFeature) => {
    setEditing(feature);
    setTitle(feature.title);
    setCategory(feature.category);
    setDescription(feature.description ?? '');
    setCounterMax(feature.counterMax ? String(feature.counterMax) : '');
    setPoolOwnerId(feature.poolOwnerId != null ? String(feature.poolOwnerId) : '');
    // Cases initialisées sur la recharge EFFECTIVE : choix du joueur s'il y en a,
    // sinon la règle SRD du catalogue au niveau de la classe qui accorde la capacité.
    const eff = effectiveFeatureReset(feature, ownerLevelOf(feature.catalogId));
    setResetShort(eff === 'short');
    setResetLong(eff === 'short' || eff === 'long');
    setShowTemplateHelp(false);
    setShowModal(true);
  };

  const save = async () => {
    if (!title.trim()) {
      onError(t('traits.le.titre.est.requis'));
      return;
    }
    // Rattaché à un compteur partagé : le trait n'a plus de compteur propre.
    const poolId = poolOwnerId === '' ? null : Number(poolOwnerId);
    const cm = counterMax.trim() ? Math.max(0, Number(counterMax)) : null;
    const cmVal = poolId !== null ? null : cm !== null && cm > 0 ? cm : null;
    // Un repos court inclut le repos long : court ⇒ les deux. Décochées = manuel.
    let resetType: FeatureResetType | null = !cmVal
      ? null
      : resetShort
        ? 'short'
        : resetLong
          ? 'long'
          : 'none';
    if (cmVal && editing?.catalogId) {
      // Trait de catalogue : le choix du joueur n'est stocké que s'il S'ÉCARTE
      // de la règle SRD — sinon null et le trait continue de suivre le catalogue
      // (y compris ses paliers de niveau, ex. Inspiration bardique au niv. 5).
      const def = findClassFeature(editing.catalogId);
      if (def?.resource) {
        const catalogReset = effectiveFeatureReset(
          { catalogId: editing.catalogId, resetType: null },
          ownerLevelOf(editing.catalogId),
        );
        if (resetType === catalogReset) resetType = null;
      }
    }
    setSaving(true);
    try {
      if (editing) {
        ownEcho.stamp();
        await api.patch(`/api/character-features/${editing.id}`, {
          title: title.trim(),
          category,
          description: description.trim() || null,
          counterMax: cmVal,
          resetType,
          poolOwnerId: poolId,
        });
      } else {
        ownEcho.stamp();
        await api.post(`/api/characters/${charId}/features`, {
          title: title.trim(),
          category,
          description: description.trim() || undefined,
          counterMax: cmVal ?? undefined,
          resetType,
          poolOwnerId: poolId,
        });
      }
      setShowModal(false);
      await load();
      await onSaved();
    } catch {
      onError(t('traits.erreur.lors.de.la.sauvegarde'));
    } finally {
      setSaving(false);
    }
  };

  const adjustCounter = async (feature: CharacterFeature, delta: number) => {
    const max = feature.counterMax ?? 0;
    const current = feature.counterCurrent ?? max;
    const next = Math.max(0, Math.min(max, current + delta));
    if (next === current) return;
    try {
      ownEcho.stamp();
      await api.patch(`/api/character-features/${feature.id}`, { counterCurrent: next });
      await load();
    } catch {
      onError(t('traits.erreur.de.mise.a.jour'));
    }
  };

  const remove = async (id: number) => {
    try {
      ownEcho.stamp();
      await api.delete(`/api/character-features/${id}`);
      await load();
      await onSaved();
    } catch {
      onError(t('traits.erreur.lors.de.la.suppression'));
    }
  };

  // Drag-to-reorder within ONE category section: the client sends the group's
  // ids, the server rewrites their sort_order (interleaved values across
  // groups are fine — ordering only matters within a category after
  // grouping). Optimistic move, rollback + message on failure.
  const reorderGroup = async (nextIds: number[]) => {
    const prev = features;
    const moved = new Set(nextIds);
    const byId = new Map(features.map((f) => [f.id, f]));
    const reordered = nextIds.map((id) => byId.get(id)).filter((f) => f !== undefined);
    setFeatures([...features.filter((f) => !moved.has(f.id)), ...reordered]);
    try {
      ownEcho.stamp();
      await api.patch(`/api/characters/${charId}/features/order`, { order: nextIds });
    } catch {
      setFeatures(prev);
      onError(t('traits.reorganisation.non.enregistree'));
    }
  };

  // Catalogue : ajout en 1 clic — le compteur est déduit de la formule SRD côté API
  const addFromCatalog = async (def: ClassFeatureDef) => {
    try {
      ownEcho.stamp();
      // Ressource partagée : ajouter une utilisation ajoute d'office son
      // compteur s'il manque — sans lui, rien ne la range dans Survie.
      const ownerDef = def.pool ? findClassFeature(def.pool) : null;
      if (ownerDef && !features.some((f) => f.catalogId === ownerDef.id)) {
        await api.post(`/api/characters/${charId}/features`, {
          title: ownerDef.name,
          category: 'class',
          description: ownerDef.description,
          catalogId: ownerDef.id,
        });
      }
      await api.post(`/api/characters/${charId}/features`, {
        title: def.name,
        category: 'class',
        description: def.description,
        catalogId: def.id,
      });
      await load();
      await onSaved();
    } catch {
      onError(t('traits.erreur.d.ajout.depuis.le.catalogue'));
    }
  };

  // Manifestation occulte, imprégnation d'artificier : même POST, catalog_id =
  // id de catalogue — le compteur éventuel se dérive côté API (findClassFeature
  // connaît WARLOCK_INVOCATIONS et ARTIFICER_INFUSIONS).
  const addPick = async (pick: CatalogPick) => {
    try {
      ownEcho.stamp();
      await api.post(`/api/characters/${charId}/features`, {
        title: pick.name,
        category: 'class',
        description: pick.description,
        catalogId: pick.id,
      });
      await load();
      await onSaved();
    } catch {
      onError(t('traits.erreur.d.ajout.depuis.le.catalogue'));
    }
  };

  // Ressources partagées : par ligne qui porte un compteur, ses utilisations —
  // et la réciproque, pour la pastille « puise dans … » d'un trait.
  const poolUses = useMemo(() => groupFeaturePools(features), [features]);
  const poolOwnerOf = useMemo(() => {
    const out = new Map<number, CharacterFeature>();
    for (const [ownerId, uses] of poolUses) {
      const owner = features.find((f) => f.id === ownerId);
      if (owner) for (const use of uses) out.set(use.id, owner);
    }
    return out;
  }, [features, poolUses]);
  // Candidates au rattachement manuel : les lignes à compteur, hors le trait édité.
  const poolOwners = features.filter((f) => (f.counterMax ?? 0) > 0 && f.id !== editing?.id);
  // Utilisation du catalogue : le compteur que la règle SRD lui donne (lecture seule).
  const catalogPoolId = editing?.catalogId ? findClassFeature(editing.catalogId)?.pool : undefined;
  const catalogPoolDef = catalogPoolId ? findClassFeature(catalogPoolId) : null;

  // Group features by category
  const categories = Object.keys(FEATURE_CATEGORY_LABELS_FR) as FeatureCategory[];
  const grouped = categories
    .map((cat) => ({
      category: cat,
      items: features.filter((f) => f.category === cat),
    }))
    .filter((g) => g.items.length > 0);

  const addedCatalogIds = new Set(features.map((f) => f.catalogId).filter(Boolean) as string[]);

  if (loading) {
    return <p className="text-sm text-ink-400 animate-pulse">{t('traits.chargement')}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between" data-tuto="traits-liste">
        <h2 className="section-title">
          {t('traits.traits')}{' '}
          <span className="text-ink-400 text-sm font-normal">({features.length})</span>
        </h2>
        <button type="button" onClick={openCreate} className="btn-primary text-sm px-3 py-1.5">
          {t('traits.ajouter')}
        </button>
      </div>

      {/* Catalogue SRD par classe/niveau — ajout en 1 clic avec compteur pré-rempli */}
      <CatalogCard
        character={character}
        charId={charId}
        features={features}
        addedCatalogIds={addedCatalogIds}
        onAdd={addFromCatalog}
        onAddPick={addPick}
        onForget={remove}
        onError={onError}
      />

      {features.length === 0 ? (
        <div className="card p-8">
          <EmptyState
            icon={<Glyph name="list" />}
            title={t('traits.aucun.trait')}
            hint={t('traits.ajoute.tes.capacites.de.classe.traits.raciaux.dons.ou.toute')}
          />
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <div key={group.category}>
              <div className="text-xs font-semibold text-ink-400 uppercase tracking-wide mb-2">
                {featureCategoryLabel(group.category)} ({group.items.length})
              </div>
              <SortableGrid
                ids={group.items.map((f) => f.id)}
                onReorder={reorderGroup}
                labelOf={(id) => features.find((f) => f.id === Number(id))?.title ?? ''}
                className="grid gap-3 sm:grid-cols-2"
              >
                {group.items.map((feature) => {
                  const rendered = featDesc(feature)
                    ? renderFeatureTemplate(featDesc(feature) as string, character)
                    : null;
                  const rollTable = feature.catalogId
                    ? findClassFeature(feature.catalogId)?.rollTable
                    : undefined;
                  return (
                    <SortableCard
                      key={feature.id}
                      id={feature.id}
                      label={t('traits.deplacer.featname.feature', {
                        featName: featName(feature),
                      })}
                    >
                      {(handle, isDragging) => (
                        <div
                          className={`card p-4 flex flex-col gap-2 ${isDragging ? 'card-dragging' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-display font-semibold text-ink-800">
                              {featName(feature)}
                            </h3>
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
                              {group.items.length > 1 && handle}
                            </div>
                          </div>
                          {rendered && (
                            <p className="text-sm text-ink-600 whitespace-pre-line">{rendered}</p>
                          )}

                          {/* Charge counter widget */}
                          {feature.counterMax &&
                            feature.counterMax > 0 &&
                            (() => {
                              const max = feature.counterMax;
                              const current = feature.counterCurrent ?? max;
                              const pct = Math.round((current / max) * 100);
                              const barColor =
                                current === 0
                                  ? 'bg-red-500'
                                  : pct <= 50
                                    ? 'bg-yellow-500'
                                    : 'bg-green-500';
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
                              const eff = effectiveFeatureReset(
                                feature,
                                ownerLevelOf(feature.catalogId),
                              );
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
                                  ↻{' '}
                                  {eff === 'short'
                                    ? t('traits.repos.court')
                                    : t('traits.repos.long')}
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
                })}
              </SortableGrid>
            </div>
          ))}
        </div>
      )}

      {/* Add/Edit modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? t('traits.modifier.le.trait') : t('traits.nouveau.trait')}
      >
        <div className="space-y-3">
          <label className="block">
            <span className="label">{t('traits.titre')}</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('traits.recuperation.arcanique')}
              autoFocus
            />
          </label>

          <label className="block">
            <span className="label">{t('traits.categorie')}</span>
            <select
              className="input"
              value={category}
              onChange={(e) => setCategory(e.target.value as FeatureCategory)}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {featureCategoryLabel(cat)}
                </option>
              ))}
            </select>
          </label>

          {/* Ressource partagée : un trait peut puiser dans un compteur existant
              (Conduit divin, ki…) — il n'a alors pas de compteur propre. Une
              utilisation du catalogue suit sa règle : lien en lecture seule. */}
          {catalogPoolDef && poolOwnerId === '' ? (
            <p className="text-xs text-ink-500 bg-gold-100/60 border border-gold-300 rounded-lg px-3 py-2">
              <Glyph name="link" className="text-gold-700" />{' '}
              {t('traits.compteur.partage.catalogue', {
                pool_title: featName({ title: catalogPoolDef.name, catalogId: catalogPoolDef.id }),
              })}
            </p>
          ) : poolOwners.length > 0 ? (
            <label className="block">
              <span className="label">{t('traits.compteur.partage')}</span>
              <select
                className="input"
                value={poolOwnerId}
                onChange={(e) => setPoolOwnerId(e.target.value)}
              >
                <option value="">{t('traits.compteur.partage.aucun')}</option>
                {poolOwners.map((owner) => (
                  <option key={owner.id} value={String(owner.id)}>
                    {featName(owner)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {poolOwnerId !== '' && (
            <p className="text-xs text-ink-400">{t('traits.compteur.partage.aide')}</p>
          )}

          <label className="block">
            <span className="label">{t('traits.description')}</span>
            <textarea
              className="input min-h-[120px] resize-y"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('traits.une.fois.par.jour.lors.d')}
            />
          </label>

          {/* Charge counter (optional) — absent quand le trait puise dans un compteur partagé */}
          {poolOwnerId === '' && (
            <label className="block">
              <span className="label">{t('traits.compteur.de.charges.optionnel')}</span>
              <input
                type="number"
                min={0}
                className="input"
                value={counterMax}
                onChange={(e) => setCounterMax(e.target.value)}
                placeholder={t('traits.laisser.vide.pour.aucun.compteur')}
              />
              <p className="text-xs text-ink-400 mt-1">
                {t('traits.pour.les.points.de.ki.utilisations')}
                {counterMax && Number(counterMax) > 0
                  ? ` ${t('traits.le.compteur.demarre.au.maximum')}`
                  : ''}
              </p>
            </label>
          )}

          {/* Recharge aux repos — pour TOUS les traits à compteur : les cases sont
              pré-cochées sur la règle SRD pour un trait du catalogue, et le choix
              du joueur n'est mémorisé que s'il s'en écarte */}
          {poolOwnerId === '' && counterMax.trim() !== '' && Number(counterMax) > 0 && (
            <div className="bg-parchment-50 rounded-lg p-3 border border-parchment-200 space-y-1.5">
              <span className="text-xs font-medium text-ink-500 block">
                {t('traits.le.compteur.se.restaure.aux.repos')}
              </span>
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={resetShort}
                  onChange={(e) => {
                    setResetShort(e.target.checked);
                    if (e.target.checked) setResetLong(true); // court ⇒ long aussi
                  }}
                  className="w-4 h-4 accent-blood-600"
                />
                {t('traits.repos.court.et.donc.long')}
              </label>
              <label className="flex items-center gap-2 text-sm text-ink-700">
                <input
                  type="checkbox"
                  checked={resetLong}
                  onChange={(e) => {
                    setResetLong(e.target.checked);
                    if (!e.target.checked) setResetShort(false); // pas de court sans long
                  }}
                  className="w-4 h-4 accent-blood-600"
                />
                {t('traits.repos.long.uniquement')}
              </label>
              {editing?.catalogId && (
                <p className="text-[11px] text-ink-400 italic">
                  {t('traits.pre.coche.sur.la.regle.du')}
                </p>
              )}
              {!resetShort && !resetLong && (
                <p className="text-xs text-ink-400">
                  {t('traits.aucune.case.cochee.rechargement.manuel.uniquement')}
                </p>
              )}
            </div>
          )}

          {/* Live preview */}
          {description.trim() && (
            <div className="bg-parchment-100 rounded-lg p-3">
              <span className="text-xs font-medium text-ink-400 block mb-1">
                {t('traits.apercu')}
              </span>
              <p className="text-sm text-ink-700 whitespace-pre-line">
                {renderFeatureTemplate(description, character)}
              </p>
            </div>
          )}

          {/* Template help */}
          <button
            type="button"
            onClick={() => setShowTemplateHelp((s) => !s)}
            className="text-xs text-blood-500 hover:underline"
          >
            {showTemplateHelp ? '▼' : '▶'} {t('traits.variables.de.modele')}
          </button>
          {showTemplateHelp && (
            <div className="bg-parchment-50 rounded-lg p-3 border border-parchment-200">
              <p className="text-xs text-ink-500 mb-2">
                {t('traits.utilisez')}{' '}
                <code className="bg-parchment-200 px-1 rounded">{'{{variable}}'}</code>{' '}
                {t('traits.pour.inserer.une.valeur.calculee.depuis.votre')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {TEMPLATE_VARIABLES.map((v) => (
                  <div key={v.syntax} className="flex items-center gap-2 text-xs">
                    <code className="bg-parchment-200 px-1.5 py-0.5 rounded text-blood-800 font-mono shrink-0">
                      {v.syntax}
                    </code>
                    <span className="text-ink-500">
                      {TEMPLATE_VAR_KEYS[v.syntax] ? t(TEMPLATE_VAR_KEYS[v.syntax]) : v.description}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={save}
              disabled={saving || !title.trim()}
              className="btn-primary flex-1 disabled:opacity-50"
            >
              {saving ? '…' : editing ? t('common.save') : t('traits.creer')}
            </button>
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="btn-ghost text-ink-700"
            >
              {t('traits.annuler')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
