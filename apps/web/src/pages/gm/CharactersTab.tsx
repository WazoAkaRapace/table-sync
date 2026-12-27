// Extrait de GmDashboardPage.tsx — gate modularity R1 : le monolithe ne
// regrandit jamais. Onglet « Personnages » du pupitre du MD.

import type { CharacterSummary } from '@table-sync/shared';
import {
  abilityModifier,
  passivePerception,
  proficiencyBonus,
  skillProficiencyLevel,
} from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../api';
import { EmptyState, Modal } from '../../components/ui';
import { Glyph } from '../../components/Glyph';
import { activeCharactersFirst } from '../../utils';
import { type RosterOverviewEntry } from '../GmDashboardPage-lib';

export function CharactersTab({
  characters,
  partyId,
  onReload,
  syncedCharacter,
}: {
  characters: CharacterSummary[];
  partyId: string;
  onReload: () => void;
  /** Coup de pouce ciblé : un character:change/inventory:change ne rafraîche
   *  que la vue d'ensemble (une petite requête ETaguée). */
  syncedCharacter: { id: number; n: number } | null;
}) {
  const { t } = useTranslation();
  const [deleteTarget, setDeleteTarget] = useState<CharacterSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [overview, setOverview] = useState<Record<number, RosterOverviewEntry>>({});

  // UNE requête pour tout le groupe : le serveur rend par personnage les 4
  // chiffres dérivés (CA effective, % de charge, ration, eau pleine) —
  // l'ancienne forme téléchargeait l'inventaire ENTIER de chaque joueur.
  const loadOverview = useCallback(async () => {
    try {
      const res = await api.get<{ overview: RosterOverviewEntry[] }>(
        `/api/parties/${partyId}/roster-overview`,
      );
      const map: Record<number, RosterOverviewEntry> = {};
      for (const o of res.data.overview ?? []) map[o.characterId] = o;
      setOverview(map);
    } catch {
      /* silencieux — les cartes gardent leurs données */
    }
  }, [partyId]);

  // Clé = ids joints (pas l'identité du tableau) : un rechargement du groupe
  // qui ne change PAS le roster ne re-demande pas la vue d'ensemble.
  const rosterKey = characters.map((c) => c.id).join(',');
  useEffect(() => {
    if (characters.length > 0) void loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rosterKey résume `characters` — une identité de tableau neuve sans changement de roster ne doit pas re-demander la vue
  }, [rosterKey, loadOverview]);

  // Refetch ciblé (character:change / inventory:change d'un joueur) : la vue
  // d'ensemble est ETaguée — inchangée, la requête repart en 304.
  useEffect(() => {
    if (!syncedCharacter) return;
    void loadOverview();
  }, [syncedCharacter, loadOverview]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/characters/${deleteTarget.id}`);
      setDeleteTarget(null);
      onReload();
    } catch {
      // error handled by parent
    } finally {
      setDeleting(false);
    }
  }

  if (characters.length === 0) {
    return (
      <EmptyState
        icon={<Glyph name="mage" />}
        title={t('md.aucun.personnage')}
        hint={t('md.les.joueurs.doivent.creer.leurs')}
      />
    );
  }

  // Active sheets read first — hidden (secret prep) cards sink below their marker.
  const ordered = activeCharactersFirst(characters);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {ordered.map((c) => {
        const ov = overview[c.id];
        const dexMod = abilityModifier(c.dexterity ?? 10);
        const wisMod = abilityModifier(c.wisdom ?? 10);
        const level = c.level ?? 1;
        const prof = proficiencyBonus(level);
        const perceptionLevel = skillProficiencyLevel(c, 'perception');
        const pp = passivePerception(wisMod, prof, perceptionLevel);
        // CA : l'override manuel prime, puis la valeur PRÉCALCULÉE du serveur
        // (roster-overview), puis l'approximation DEX à nu.
        const effectiveAC = c.armorClassOverride ?? ov?.ac ?? 10 + dexMod;
        const weightPct = ov ? Math.min(100, Math.round(ov.weightPct ?? 0)) : 0;
        const hpPct =
          c.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((c.currentHp / c.maxHp) * 100))) : 0;
        const hpColor =
          c.currentHp <= 0
            ? 'bg-red-500'
            : hpPct < 33
              ? 'bg-orange-500'
              : hpPct < 66
                ? 'bg-yellow-500'
                : 'bg-green-500';

        // Rations / eau pleine : comptées côté serveur (mêmes règles — les
        // gourdes « empty » ne comptent pas).
        const foodCount = ov?.foodCount ?? 0;
        const fullWaterCount = ov?.fullWaterCount ?? 0;

        const exhColor =
          c.exhaustion === 0
            ? 'bg-green-500'
            : c.exhaustion <= 2
              ? 'bg-yellow-500'
              : c.exhaustion <= 4
                ? 'bg-orange-500'
                : 'bg-red-500';

        return (
          <div key={c.id} className="card p-4 hover:shadow-md transition-shadow">
            {/* Header: portrait + name + class */}
            <div className="flex items-start justify-between gap-2">
              <Link
                to={`/party/${partyId}/character/${c.id}`}
                className="min-w-0 flex-1 flex items-center gap-2 min-h-11"
              >
                {c.portraitUrl ? (
                  <img
                    src={c.portraitUrl}
                    alt={c.name}
                    className="w-10 h-10 rounded-full object-cover border border-parchment-300 shrink-0"
                  />
                ) : null}
                <div className="min-w-0">
                  <h3 className="font-display font-semibold truncate flex items-center gap-2">
                    <span className="truncate">{c.name}</span>
                    {c.hidden && (
                      <span
                        className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-medium text-ink-600"
                        title={t('md.cache.des.autres.joueurs.par.son')}
                      >
                        {t('md.cache')}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-ink-400">
                    {c.classes && c.classes.length > 1
                      ? `${c.classes.map((e) => `${e.classKey} ${e.level}`).join('/')} `
                      : c.characterClass
                        ? `${c.characterClass} `
                        : ''}
                    {c.level ? t('md.niv', { niveau: c.level }) : ''}
                    {c.race ? ` · ${c.race}` : ''}
                  </p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setDeleteTarget(c)}
                className="text-ink-400 hover:text-red-700 text-sm shrink-0 inline-flex items-center justify-center min-w-11 min-h-11 rounded-lg hover:bg-red-50"
                aria-label={t('md.supprimer.c.name', { c_name: c.name })}
                title={t('md.supprimer.le.personnage')}
              >
                <Glyph name="trash" />
              </button>
            </div>

            {/* HP bar */}
            <div className="mt-3">
              <div className="flex items-center justify-between text-xs text-ink-500 mb-1">
                <span className="inline-flex items-center gap-0.5">
                  <Glyph name="heart" /> {t('md.pv')}
                </span>
                <span className="font-medium">
                  {c.currentHp}
                  {c.tempHp > 0 ? ` (+${c.tempHp})` : ''} / {c.maxHp}
                </span>
              </div>
              <div className="h-2 bg-parchment-200 rounded-full overflow-hidden">
                <div
                  className={`h-full ${hpColor} transition-all rounded-full`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            {/* Inventory weight bar */}
            {ov?.weightKg != null && ov?.capacityKg != null && (
              <div className="mt-2">
                <div className="flex items-center justify-between text-xs text-ink-500 mb-1">
                  <span className="inline-flex items-center gap-0.5">
                    <Glyph name="pack" /> {t('md.sac')}
                  </span>
                  <span>
                    {ov.weightKg.toFixed(1)} / {ov.capacityKg.toFixed(0)} kg ({weightPct}%)
                  </span>
                </div>
                <div className="h-1.5 bg-parchment-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all rounded-full ${
                      weightPct > 100
                        ? 'bg-red-500'
                        : weightPct > 60
                          ? 'bg-orange-400'
                          : 'bg-blue-400'
                    }`}
                    style={{ width: `${Math.min(100, weightPct)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Stats row: CA, PP, food, water */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-medium inline-flex items-center gap-0.5">
                <Glyph name="shield" /> {t('md.ca')}{' '}
                <span className="text-ink-800 font-bold">{effectiveAC}</span>
              </span>
              <span className="font-medium inline-flex items-center gap-0.5">
                <Glyph name="eye" /> {t('md.pp')}{' '}
                <span className="text-ink-800 font-bold">{pp}</span>
              </span>
              <span className="text-ink-500 inline-flex items-center gap-0.5">
                <Glyph name="food" /> {foodCount}
              </span>
              <span className="text-ink-500 inline-flex items-center gap-0.5">
                <Glyph name="water" /> {fullWaterCount}
              </span>
              {c.exhaustion > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${exhColor}`} />
                  <span className="text-ink-500">{t('md.epuis', { niveau: c.exhaustion })}</span>
                </span>
              )}
              {c.currentHp <= 0 && (
                <span className="text-red-700 font-medium">
                  <Glyph name="water" /> {c.deathSaveSuccesses}/3 <Glyph name="check" /> ·{' '}
                  {c.deathSaveFailures}/3 <Glyph name="close" />
                </span>
              )}
            </div>

            {/* Conditions */}
            {c.conditions && c.conditions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {c.conditions.map((cond) => (
                  <span
                    key={cond}
                    className="text-[10px] px-1.5 py-0.5 rounded-full bg-blood-50 text-blood-500 border border-blood-200"
                  >
                    {cond}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <Modal
          open={!!deleteTarget}
          onClose={() => !deleting && setDeleteTarget(null)}
          title={t('md.supprimer.deletetarget.name', { deleteTarget_name: deleteTarget.name })}
        >
          <p className="text-sm text-ink-500 mb-4">
            {t('md.cette.action.est.irreversible.tout.l')}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
              className="btn-secondary flex-1"
            >
              {t('md.annuler')}
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              className="btn-primary flex-1 bg-red-600 hover:brightness-90"
            >
              {deleting ? t('md.suppression') : t('md.supprimer.bouton')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
