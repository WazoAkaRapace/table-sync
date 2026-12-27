import type { Dispatch, SetStateAction } from 'react';
import type { GmaEntity, Npc, NpcDisposition, NpcStatus } from '@table-sync/shared';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import { Modal } from '../components/ui';
import { Glyph } from '../components/Glyph';
import { DISPOSITION_OPTIONS, NO_FACTION, STATUS_OPTIONS, type ViewFilter } from './npc-parts';
import { NpcCard } from './npc-cards';

// ---------- Filter bar ----------

export function FilterBar({
  search,
  setSearch,
  dispositionFilter,
  setDispositionFilter,
  statusFilter,
  setStatusFilter,
  view,
  setView,
}: {
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  dispositionFilter: '' | NpcDisposition;
  setDispositionFilter: Dispatch<SetStateAction<'' | NpcDisposition>>;
  statusFilter: '' | NpcStatus;
  setStatusFilter: Dispatch<SetStateAction<'' | NpcStatus>>;
  view: ViewFilter;
  setView: Dispatch<SetStateAction<ViewFilter>>;
}) {
  const { t } = useTranslation();
  return (
    <div className="card p-3 space-y-3">
      <input
        type="search"
        className="input"
        placeholder={t('pnj.rechercher.un.pnj')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        aria-label={t('pnj.rechercher.un.pnj')}
      />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <select
          className="input min-h-11"
          value={dispositionFilter}
          onChange={(e) => setDispositionFilter(e.target.value as '' | NpcDisposition)}
          aria-label={t('pnj.filtrer.par.disposition')}
        >
          <option value="">{t('pnj.toutes.dispositions')}</option>
          {DISPOSITION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.labelKey)}
            </option>
          ))}
        </select>
        <select
          className="input min-h-11"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as '' | NpcStatus)}
          aria-label={t('pnj.filtrer.par.statut')}
        >
          <option value="">{t('pnj.tous.statuts')}</option>
          {STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.labelKey)}
            </option>
          ))}
        </select>
        <select
          className="input min-h-11 col-span-2 sm:col-span-1"
          value={view}
          onChange={(e) => setView(e.target.value as ViewFilter)}
          aria-label={t('pnj.filtrer.par.visibilite')}
        >
          <option value="all">{t('pnj.tous')}</option>
          <option value="shared">{t('pnj.partages')}</option>
          <option value="mine">{t('pnj.les.miens')}</option>
        </select>
      </div>
    </div>
  );
}

// ---------- Registry grid grouped by faction ----------

export function FactionSections({
  grouped,
  collapsedFactions,
  filtersActive,
  toggleFaction,
  partyId,
  gmaByNpcId,
  isGM,
  openEdit,
  setDeleting,
  setOriginEntity,
  setDetailNpc,
}: {
  grouped: [string, Npc[]][];
  collapsedFactions: Set<string>;
  filtersActive: boolean;
  toggleFaction: (faction: string) => void;
  partyId: string;
  gmaByNpcId: Map<number, GmaEntity[]>;
  isGM: boolean;
  openEdit: (npc: Npc) => void;
  setDeleting: Dispatch<SetStateAction<Npc | null>>;
  setOriginEntity: Dispatch<SetStateAction<GmaEntity | null>>;
  setDetailNpc: Dispatch<SetStateAction<Npc | null>>;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  return (
    <div className="space-y-6 register-rise">
      {grouped.map(([faction, group]) => {
        const label = faction === NO_FACTION ? t('pnj.sans.faction') : faction;
        const isCollapsed = !filtersActive && collapsedFactions.has(faction);
        return (
          <section key={faction}>
            <h2 className="mb-1">
              <button
                type="button"
                onClick={() => toggleFaction(faction)}
                aria-expanded={!isCollapsed}
                className="w-full min-h-11 flex items-center gap-2 text-left"
              >
                <span className="text-blood-500 shrink-0" aria-hidden="true">
                  <Glyph name="lily" />
                </span>
                <span className="section-title truncate">{label}</span>
                <span className="text-ink-400 text-sm font-normal tabular-nums shrink-0">
                  ({group.length})
                </span>
                <span
                  className={`text-ink-400 chevron ml-auto ${isCollapsed ? 'is-closed' : 'is-open'}`}
                  aria-hidden="true"
                >
                  ▼
                </span>
              </button>
            </h2>
            <div className={`expand-grid ${isCollapsed ? 'is-collapsed' : ''}`}>
              <div className="expand-inner">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 pb-3">
                  {group.map((npc) => (
                    <NpcCard
                      key={npc.id}
                      npc={npc}
                      gma={gmaByNpcId.get(npc.id) ?? []}
                      partyId={partyId!}
                      canEdit={
                        isGM || npc.createdBy === user?.id || (npc.isShared && npc.allowMemberEdit)
                      }
                      canDelete={isGM || npc.createdBy === user?.id}
                      onEdit={() => openEdit(npc)}
                      onDelete={() => setDeleting(npc)}
                      onGma={() => {
                        const list = gmaByNpcId.get(npc.id) ?? [];
                        setOriginEntity(list[list.length - 1] ?? null);
                      }}
                      onDetail={() => setDetailNpc(npc)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------- Delete confirmation ----------

export function DeleteConfirmModal({
  deleting,
  deleteBusy,
  setDeleting,
  confirmDelete,
}: {
  deleting: Npc;
  deleteBusy: boolean;
  setDeleting: Dispatch<SetStateAction<Npc | null>>;
  confirmDelete: () => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      open={true}
      onClose={() => !deleteBusy && setDeleting(null)}
      title={t('pnj.supprimer.deleting.name', { deleting_name: deleting.name })}
    >
      <p className="text-sm text-ink-500 mb-4">{t('pnj.cette.action.est.irreversible.le.pnj')}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setDeleting(null)}
          disabled={deleteBusy}
          className="btn-secondary flex-1"
        >
          {t('pnj.annuler')}
        </button>
        <button
          type="button"
          onClick={confirmDelete}
          disabled={deleteBusy}
          className="btn-primary flex-1 bg-red-600 hover:brightness-90"
        >
          {deleteBusy ? t('pnj.suppression') : t('common.delete')}
        </button>
      </div>
    </Modal>
  );
}
