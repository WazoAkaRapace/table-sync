/**
 * Catalogue SRD de l'onglet Traits — capacités par classe / sous-classe /
 * niveau, ajout en 1 clic, et sous-section des manifestations occultes.
 * Sorti de CharacterFeaturesTab.tsx (ratchet de taille R1) — déplacement pur.
 */
import {
  type Character,
  classesOf,
  classLevelOf,
  DND_CLASSES,
  eldritchInvocationsCount,
  findClass,
  renderFeatureTemplate,
} from '@table-sync/shared';
import {
  type PactBoon,
  WARLOCK_INVOCATIONS,
  type WarlockInvocation,
} from '@table-sync/shared/warlockInvocations';
import {
  CLASS_FEATURES,
  CLASS_SUBCLASSES,
  type ClassFeatureDef,
  findClassFeature,
  findClassFeatureClass,
  nextClassFeatureGains,
} from '@table-sync/shared/classFeatures';
import { Glyph } from '../components/Glyph';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { classNameLabel } from '../i18n/labels';
import { defDesc, defName } from './CharacterFeaturesTab-lib';

// ---------- Catalogue SRD (capacités par classe/niveau) ----------

function resetLabel(
  def: ClassFeatureDef,
  character: Character,
  t: (key: string) => string,
): string | null {
  if (!def.resource) return null;
  const owner = findClassFeatureClass(def.id);
  const ownerLevel = owner
    ? (classesOf(character).find((c) => findClass(c.classKey)?.name === owner)?.level ??
      character.level ??
      1)
    : (character.level ?? 1);
  const short =
    def.resource.reset === 'short' ||
    (def.resource.shortFromLevel !== undefined && ownerLevel >= def.resource.shortFromLevel);
  const unit = def.resource.unit === 'PV' ? ` ${t('sorts.pv')}` : '';
  const rest = short ? t('traits.recharge.court') : t('traits.recharge.long');
  return `${unit || t('traits.util')}${rest}`;
}

export function CatalogCard({
  character,
  addedCatalogIds,
  onAdd,
  onAddInvocation,
}: {
  character: Character;
  addedCatalogIds: Set<string>;
  onAdd: (def: ClassFeatureDef) => Promise<void>;
  onAddInvocation: (inv: WarlockInvocation) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ownLines = classesOf(character);
  const charClassName =
    findClass(character.characterClass)?.name ?? ownLines[0]?.classKey ?? 'Guerrier';
  const [cls, setCls] = useState(charClassName);
  const [subFilter, setSubFilter] = useState('base');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  useEffect(() => {
    setCls(charClassName);
    setSubFilter('base');
  }, [charClassName]);

  // Multiclassage : le verrou « acquis » se juge au niveau de LA ligne de
  // classe parcourue, pas au niveau total du personnage.
  const ownLine = ownLines.find((c) => findClass(c.classKey)?.name === cls);
  const level = ownLine?.level ?? 0;
  const isOwnClass = level > 0;
  const subclasses = CLASS_SUBCLASSES[cls] ?? [];
  const defs: ClassFeatureDef[] =
    subFilter === 'base'
      ? (CLASS_FEATURES[cls] ?? [])
      : (subclasses.find((s) => s.key === subFilter)?.features ?? []);
  const sorted = [...defs].sort((a, b) => a.level - b.level);

  // Prochaines acquisitions : une par ligne de classe (multiclassage)
  const nextGains = nextClassFeatureGains(character);

  const add = async (def: ClassFeatureDef) => {
    setAddingId(def.id);
    try {
      await onAdd(def);
    } finally {
      setAddingId(null);
    }
  };

  // ---------- Manifestations occultes (sous-section Occultiste) ----------
  // Visible dès que le personnage EST occultiste (pas seulement quand le
  // catalogue affiche la classe). Compteur borné au niveau d'occultiste,
  // prérequis de niveau/pacte grisés avec la raison — orange règle, or magie.
  const warlockLevel = classLevelOf(character, 'Occultiste');
  const isWarlock = warlockLevel > 0;
  const invocationMax = isWarlock ? eldritchInvocationsCount(warlockLevel) : 0;
  const knownInvocationIds = new Set(
    WARLOCK_INVOCATIONS.map((i) => i.id).filter((id) => addedCatalogIds.has(id)),
  );
  const invocationKnown = knownInvocationIds.size;
  // Faveur de pacte posée (prérequis pacte des manifestations) — les traits
  // mutex occultiste-faveur-* existants servent de vérité.
  const hasBoon = (boon: PactBoon) => addedCatalogIds.has(`occultiste-faveur-${boon}`);
  const addInvocationRow = async (inv: WarlockInvocation) => {
    setAddingId(inv.id);
    try {
      await onAddInvocation(inv);
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="card p-4" data-tuto="traits-catalogue">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 text-sm font-semibold text-ink-700 hover:text-blood-400 transition-colors inline-flex min-h-11 py-1"
          aria-expanded={open}
        >
          <span aria-hidden="true">
            <Glyph name="book" />
          </span>
          {t('traits.catalogue.de.classe')}
          <span className="text-xs font-normal text-ink-400">{open ? '▼' : '▶'}</span>
        </button>
        {nextGains.length > 0 && (
          <span className="text-[11px] text-ink-500 text-right">
            {nextGains
              .map(
                (g) =>
                  `${ownLines.length > 1 ? `${classNameLabel(g.classKey)} ` : ''}${t('traits.niveau.abrege', { level: g.nextLevel })} : ${g.features
                    .map((f) => defName(f))
                    .join(', ')}`,
              )
              .join(' — ')}
          </span>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-ink-500">
              {t('traits.classe')}
              <select
                className="input py-1 text-xs w-auto"
                value={cls}
                onChange={(e) => {
                  setCls(e.target.value);
                  setSubFilter('base');
                }}
                aria-label={t('traits.classe.du.catalogue')}
              >
                {DND_CLASSES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {classNameLabel(c.name)}
                  </option>
                ))}
              </select>
            </label>
            {subclasses.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs text-ink-500">
                {t('traits.voie')}
                <select
                  className="input py-1 text-xs w-auto"
                  value={subFilter}
                  onChange={(e) => setSubFilter(e.target.value)}
                  aria-label={t('traits.sous.classe.du.catalogue')}
                >
                  <option value="base">{t('traits.classe.de.base')}</option>
                  {subclasses.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="divide-y divide-parchment-100 rounded-lg border border-parchment-200 overflow-hidden">
            {sorted.length === 0 && (
              <p className="text-xs text-ink-400 p-3">
                {t('traits.aucune.capacite.cataloguee.ici')}
              </p>
            )}
            {sorted.map((def) => {
              const added = addedCatalogIds.has(def.id);
              const locked = isOwnClass && def.level > level;
              const expanded = expandedId === def.id;
              const reset = resetLabel(def, character, t);
              // Ressource partagée : l'utilisation nomme le compteur qu'elle dépense.
              const poolDef = def.pool ? findClassFeature(def.pool) : null;
              return (
                <div key={def.id} className="bg-parchment-50/60">
                  <div className="flex items-center gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : def.id)}
                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                      aria-expanded={expanded}
                    >
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          isOwnClass && def.level <= level
                            ? 'bg-green-100 text-green-800'
                            : 'bg-parchment-200 text-ink-500'
                        }`}
                      >
                        {t('traits.niv.level', { level: def.level })}
                      </span>
                      <span className="text-sm font-medium text-ink-800 truncate">
                        {defName(def)}
                      </span>
                      {def.native && (
                        <span className="text-[10px] text-ink-400 italic shrink-0">
                          {t('traits.gere.par.la.fiche')}
                        </span>
                      )}
                      {reset && (
                        <span
                          className="text-[10px] text-blood-500 shrink-0"
                          title={
                            def.resource?.reset === 'short'
                              ? t('traits.recupere.apres.un.repos.court.ou.long')
                              : t('traits.recupere.apres.un.repos.long')
                          }
                        >
                          ↻ {reset}
                        </span>
                      )}
                    </button>
                    {added ? (
                      <span className="text-xs text-green-700 font-semibold shrink-0 inline-flex items-center gap-0.5">
                        <Glyph name="check" /> {t('traits.ajoute')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => add(def)}
                        disabled={locked || addingId === def.id}
                        className={`text-xs px-2 py-1 rounded-lg shrink-0 transition-colors ${
                          locked
                            ? 'bg-parchment-200 text-ink-400 cursor-not-allowed'
                            : 'bg-blood-600 text-white hover:bg-blood-700 disabled:opacity-50'
                        }`}
                        title={
                          locked
                            ? t('traits.necessite.le.niveau', { level: def.level })
                            : t('traits.ajouter.aux.traits')
                        }
                      >
                        {locked
                          ? t('traits.niv.level', { level: def.level })
                          : addingId === def.id
                            ? '…'
                            : t('traits.ajouter')}
                      </button>
                    )}
                  </div>
                  {expanded && (
                    <>
                      {poolDef && (
                        <p className="text-[10px] text-gold-700 px-3 pt-2 inline-flex items-center gap-1">
                          <Glyph name="link" />{' '}
                          {t('traits.puise.dans', { pool_title: defName(poolDef) })}
                        </p>
                      )}
                      <p className="text-xs text-ink-600 px-3 pb-2.5 leading-relaxed whitespace-pre-line">
                        {renderFeatureTemplate(defDesc(def), character)}
                      </p>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* — Sous-section Manifestations occultes (uniquement Occultiste) — */}
          {isWarlock && (
            <div className="rounded-lg border border-gold-300 overflow-hidden mt-3">
              <div className="flex items-center justify-between gap-2 bg-gold-50 px-3 py-2">
                <h4 className="text-sm font-semibold text-ink-800">
                  {t('traits.manifestations.occultes')}
                </h4>
                <span
                  className="text-xs font-bold tabular-nums text-gold-700"
                  data-tuto="manifestations-compteur"
                >
                  {t('traits.manifestations.compteur', {
                    known: invocationKnown,
                    max: invocationMax,
                  })}
                </span>
              </div>
              {invocationKnown >= invocationMax && (
                <p className="px-3 py-2 text-xs text-orange-700 bg-orange-50 border-t border-orange-200">
                  {t('traits.manifestations.plafond')}
                </p>
              )}
              <div className="divide-y divide-parchment-100">
                {[...WARLOCK_INVOCATIONS]
                  .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
                  .map((inv) => {
                    const added = knownInvocationIds.has(inv.id);
                    const levelLocked =
                      inv.prereqLevel !== undefined && warlockLevel < inv.prereqLevel;
                    const pactLocked = inv.prereqPact !== undefined && !hasBoon(inv.prereqPact);
                    const locked = !added && (levelLocked || pactLocked);
                    const atCap = !added && !locked && invocationKnown >= invocationMax;
                    return (
                      <div key={inv.id} className="bg-parchment-50/60">
                        <div className="flex items-center gap-2 px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setExpandedId(expandedId === inv.id ? null : inv.id)}
                            className="flex items-center gap-2 flex-1 min-w-0 text-left"
                            aria-expanded={expandedId === inv.id}
                          >
                            <span className="text-sm font-medium text-ink-800 truncate">
                              {defName(inv)}
                            </span>
                            {levelLocked && (
                              <span
                                className="text-[10px] text-orange-700 shrink-0 font-medium"
                                title={t('traits.manifestations.raison.niveau', {
                                  level: inv.prereqLevel,
                                })}
                              >
                                {t('traits.manifestations.raison.niveau', {
                                  level: inv.prereqLevel,
                                })}
                              </span>
                            )}
                            {pactLocked && (
                              <span
                                className="text-[10px] text-orange-700 shrink-0 font-medium"
                                title={t('traits.manifestations.raison.pacte', {
                                  pact: t(`traits.manifestations.pacte.${inv.prereqPact}`),
                                })}
                              >
                                {t('traits.manifestations.raison.pacte', {
                                  pact: t(`traits.manifestations.pacte.${inv.prereqPact}`),
                                })}
                              </span>
                            )}
                          </button>
                          {added ? (
                            <span className="text-xs text-green-700 font-semibold shrink-0">
                              {t('traits.ajoute')}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addInvocationRow(inv)}
                              disabled={locked || atCap || addingId === inv.id}
                              className={`text-xs px-3 min-h-[44px] rounded-lg shrink-0 transition-colors ${
                                locked || atCap
                                  ? 'bg-parchment-200 text-ink-400 cursor-not-allowed'
                                  : 'bg-gold-500 text-white hover:bg-gold-600 disabled:opacity-50'
                              }`}
                              title={
                                locked
                                  ? levelLocked
                                    ? t('traits.manifestations.raison.niveau', {
                                        level: inv.prereqLevel,
                                      })
                                    : t('traits.manifestations.raison.pacte', {
                                        pact: t(`traits.manifestations.pacte.${inv.prereqPact}`),
                                      })
                                  : atCap
                                    ? t('traits.manifestations.plafond')
                                    : t('traits.manifestations.ajouter')
                              }
                              aria-label={
                                locked
                                  ? t('traits.manifestations.raison.full', {
                                      name: defName(inv),
                                      raison: levelLocked
                                        ? t('traits.manifestations.raison.niveau', {
                                            level: inv.prereqLevel,
                                          })
                                        : t('traits.manifestations.raison.pacte', {
                                            pact: t(
                                              `traits.manifestations.pacte.${inv.prereqPact}`,
                                            ),
                                          }),
                                    })
                                  : atCap
                                    ? t('traits.manifestations.plafond')
                                    : t('traits.manifestations.ajouter.name', {
                                        name: defName(inv),
                                      })
                              }
                            >
                              {addingId === inv.id ? (
                                '…'
                              ) : locked ? (
                                <Glyph name="lock" />
                              ) : atCap ? (
                                '＋'
                              ) : (
                                t('traits.ajouter')
                              )}
                            </button>
                          )}
                        </div>
                        {expandedId === inv.id && (
                          <p className="text-xs text-ink-600 px-3 pb-2.5 leading-relaxed whitespace-pre-line">
                            {renderFeatureTemplate(defDesc(inv), character)}
                          </p>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
          <p className="text-[10px] text-ink-400">{t('traits.le.compteur.se.recharge.via.les')}</p>
        </div>
      )}
    </div>
  );
}
