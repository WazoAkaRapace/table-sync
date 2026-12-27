import type {
  GmaEntitiesResponse,
  GmaEntity,
  Npc,
  NpcDisposition,
  NpcStatus,
} from '@table-sync/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth';
import { EmptyState, ErrorMsg, SkeletonCard, SkeletonRegion } from '../components/ui';
import { useResyncOnReconnect, useSyncEvent } from '../sync';
import { usePartyRole } from '../usePartyRole';
import { Glyph } from '../components/Glyph';
import { NO_FACTION, normalizeName, gmaActionErrorMessage, type ViewFilter } from './npc-parts';
import { NpcDetailModal } from './npc-cards';
import { NpcFormModal } from './npc-form-modal';
import {
  GmaRail,
  GmaEntitySheetModal,
  GmaDiscardedModal,
  GmaLinkConfirmModal,
  GmaNpcPickerModal,
  GmaOriginModal,
} from './npc-gma';
import { DeleteConfirmModal, FactionSections, FilterBar } from './npc-sections';

export default function NpcPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const { partyId } = useParams<{ partyId: string }>();
  const { user } = useAuth();

  const [npcs, setNpcs] = useState<Npc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [dispositionFilter, setDispositionFilter] = useState<'' | NpcDisposition>('');
  const [statusFilter, setStatusFilter] = useState<'' | NpcStatus>('');
  const [view, setView] = useState<ViewFilter>('all');

  // Modal state
  const [editing, setEditing] = useState<Npc | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [deleting, setDeleting] = useState<Npc | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [detailNpc, setDetailNpc] = useState<Npc | null>(null);

  // GM Assistant (« PNJ repérés ») state
  const [gmaRes, setGmaRes] = useState<GmaEntitiesResponse | null>(null);
  const [railOpen, setRailOpen] = useState(false);
  const [sheetEntity, setSheetEntity] = useState<GmaEntity | null>(null);
  const [linkingEntity, setLinkingEntity] = useState<GmaEntity | null>(null);
  const [linkTarget, setLinkTarget] = useState<Npc | null>(null);
  const [picking, setPicking] = useState<GmaEntity | null>(null);
  const [originEntity, setOriginEntity] = useState<GmaEntity | null>(null);
  const [busyEntityId, setBusyEntityId] = useState<string | null>(null);
  const [showDiscarded, setShowDiscarded] = useState(false);

  const flash = useCallback((kind: 'success' | 'error', msg: string) => {
    setFeedback({ kind, msg });
    setTimeout(() => setFeedback(null), 2500);
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!partyId) return;
      if (!silent) setLoading(true);
      setError('');
      try {
        // Rôle du MD par la SONDE LÉGÈRE (usePartyRole → /parties/:id/me) :
        // l'ancien `GET /parties/:id` téléchargeait le roster ENTIER (~150 Ko
        // compressés) pour en tirer un booléen isGM — sur chaque montage et
        // chaque party:change/gma:change, page embarquée dans CHAQUE fiche.
        const [npcRes, gmaLinkRes] = await Promise.all([
          api.get<{ npcs: Npc[] }>(`/api/parties/${partyId}/npcs`),
          // 200 for any member (linked or not) — never an error-rate-limit hit
          api.get(`/api/parties/${partyId}/gma/link`).catch(() => null),
        ]);
        setNpcs(npcRes.data.npcs);
        if (gmaLinkRes?.data?.linked) {
          try {
            const ent = await api.get<GmaEntitiesResponse>(`/api/parties/${partyId}/gma/entities`);
            setGmaRes(ent.data);
          } catch {
            setGmaRes(null); // rail absent — never blocks the registry
          }
        } else {
          setGmaRes(null);
        }
      } catch (err: any) {
        setError(err.response?.data?.error || t('pnj.impossible.de.charger.les.pnj'));
      } finally {
        setLoading(false);
      }
    },
    [partyId, t],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Real-time sync — CHIRURGICAL : le registre ne se réveille que pour SES
  // écritures (action 'npcs' — distincte de 'custom-item' depuis le
  // vocabulaire v2) et le rail GM Assistant (gma:change). Avant, TOUT
  // party:change rechargeait la page : chaque création d'objet custom du
  // groupe re-téléchargeait le registre PNJ entier — page embarquée dans la
  // fiche de chaque joueur. (Vieux clients PWA : le serveur garde le type
  // party:change, eux écoutent large — comportement d'avant.)
  const currentPartyId = Number(partyId);
  // Rattrapage de reconnexion : page à état local — les événements du trou ne
  // seront jamais rejoués, rechargement silencieux du registre + du rail.
  useResyncOnReconnect(() => void load(true));
  useSyncEvent(
    (event) => {
      if (event.partyId !== currentPartyId) return;
      if (
        event.type === 'gma:change' ||
        (event.type === 'party:change' && event.action === 'npcs')
      ) {
        load(true); // silent — no spinner flash on sync updates
      }
    },
    [currentPartyId],
  );

  // Rôle MD : la sonde partagée ['party-role'] (une seule forme de cache pour
  // la fiche, la boîte MD et cette page).
  const roleQuery = usePartyRole(partyId ? Number(partyId) : null);
  const isGM = roleQuery.data?.isGM ?? false;

  // ---------- GM Assistant (« PNJ repérés ») ----------

  /** Unlinked, non-discarded entities = what the rail offers. */
  const railEntities = useMemo(
    () => (gmaRes?.entities ?? []).filter((e) => !e.linkedNpc && !e.discarded),
    [gmaRes],
  );

  /** Discarded entities — the « plus jamais ça » list, restorable. */
  const discardedEntities = useMemo(
    () => (gmaRes?.entities ?? []).filter((e) => e.discarded && !e.linkedNpc),
    [gmaRes],
  );

  /** npcId → linked entities, oldest link first — réconciliation : un PNJ
      peut porter une entrée GMA par séance, toutes nourrissent la même fiche. */
  const gmaByNpcId = useMemo(() => {
    const map = new Map<number, GmaEntity[]>();
    for (const e of gmaRes?.entities ?? []) {
      if (!e.linkedNpc) continue;
      const list = map.get(e.linkedNpc.id) ?? [];
      list.push(e);
      map.set(e.linkedNpc.id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.linkedNpc!.linkedAt.localeCompare(b.linkedNpc!.linkedAt));
    }
    return map;
  }, [gmaRes]);

  const canEditNpc = useCallback(
    (npc: Npc) => isGM || npc.createdBy === user?.id || (npc.isShared && npc.allowMemberEdit),
    [isGM, user?.id],
  );

  /** The local NPC behind the open origin modal (if still in the registry). */
  const originNpc = useMemo(
    () =>
      originEntity?.linkedNpc
        ? (npcs.find((n) => n.id === originEntity.linkedNpc!.id) ?? null)
        : null,
    [originEntity, npcs],
  );

  /** Other entities réconciliées on the same NPC — reachable from the modal. */
  const originSiblings = useMemo(() => {
    if (!originEntity?.linkedNpc) return [];
    return (gmaByNpcId.get(originEntity.linkedNpc.id) ?? []).filter(
      (e) => e.id !== originEntity.id,
    );
  }, [originEntity, gmaByNpcId]);

  /** Same-name suggestion: exactly one registry NPC matches the entity. An
      already-linked match stays suggested — picking it réconcilies (GMA
      re-catalogues the same person every session). */
  const suggestionFor = useCallback(
    (entity: GmaEntity): Npc | null => {
      const key = normalizeName(entity.name);
      if (!key) return null;
      const matches = npcs.filter((n) => normalizeName(n.name) === key);
      return matches.length === 1 ? matches[0] : null;
    },
    [npcs],
  );

  const busyOrIdle = busyEntityId === null;

  const importEntity = async (entity: GmaEntity): Promise<boolean> => {
    if (!partyId || !busyOrIdle) return false;
    setBusyEntityId(entity.id);
    try {
      await api.post(`/api/parties/${partyId}/gma/entities/${entity.id}/import`);
      flash('success', t('pnj.gma.ajoute.toast', { name: entity.name }));
      await load(true);
      return true;
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
      return false;
    } finally {
      setBusyEntityId(null);
    }
  };

  const linkEntity = async (entity: GmaEntity, npc: Npc, append: boolean) => {
    if (!partyId || !busyOrIdle) return;
    setBusyEntityId(entity.id);
    try {
      await api.post(`/api/parties/${partyId}/gma/entities/${entity.id}/link`, {
        npcId: npc.id,
        appendDescription: append,
      });
      flash(
        'success',
        append
          ? t('pnj.gma.lie.description.ajoutee.toast', { name: npc.name })
          : t('pnj.gma.lie.toast', { name: npc.name }),
      );
      setLinkingEntity(null);
      setLinkTarget(null);
      await load(true);
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
    } finally {
      setBusyEntityId(null);
    }
  };

  const pullEntity = async (entity: GmaEntity, append: boolean) => {
    if (!partyId || !entity.linkedNpc || !busyOrIdle) return;
    setBusyEntityId(entity.id);
    try {
      await api.post(`/api/parties/${partyId}/gma/entities/${entity.id}/pull`, {
        npcId: entity.linkedNpc.id,
        append,
      });
      flash(
        'success',
        append
          ? t('pnj.gma.description.ajoutee.toast', { name: entity.linkedNpc.name })
          : t('pnj.gma.description.reprise.toast', { name: entity.linkedNpc.name }),
      );
      await load(true);
      // Re-open the origin modal on the refreshed entity (load replaced gmaRes)
      setOriginEntity(null);
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
    } finally {
      setBusyEntityId(null);
    }
  };

  const unlinkEntity = async (entity: GmaEntity) => {
    if (!partyId || !entity.linkedNpc) return;
    setBusyEntityId(entity.id);
    try {
      await api.delete(`/api/parties/${partyId}/gma/entities/${entity.id}/link`);
      flash('success', t('pnj.gma.delie.toast', { name: entity.linkedNpc.name }));
      setOriginEntity(null);
      await load(true);
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
    } finally {
      setBusyEntityId(null);
    }
  };

  /** Écarter : GMA keep reporting it — hide it from the rail, party-wide. */
  const discardEntity = async (entity: GmaEntity) => {
    if (!partyId || !busyOrIdle) return;
    setBusyEntityId(entity.id);
    try {
      await api.post(`/api/parties/${partyId}/gma/entities/${entity.id}/discard`);
      flash('success', t('pnj.gma.ecarte.toast', { name: entity.name }));
      setSheetEntity(null);
      await load(true);
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
    } finally {
      setBusyEntityId(null);
    }
  };

  const restoreEntity = async (entity: GmaEntity) => {
    if (!partyId || !busyOrIdle) return;
    setBusyEntityId(entity.id);
    try {
      await api.delete(`/api/parties/${partyId}/gma/entities/${entity.id}/discard`);
      flash('success', t('pnj.gma.restaure.toast', { name: entity.name }));
      await load(true);
    } catch (err: any) {
      flash('error', gmaActionErrorMessage(err, t));
    } finally {
      setBusyEntityId(null);
    }
  };

  // ---------- Filtering & grouping ----------

  // Botte de foin de recherche PRÉCALCULÉE par PNJ : taper ne doit refaire que
  // le filtre, pas reconstruire une chaîne minuscule par PNJ et par frappe
  // (la description peut être longue).
  const haystackById = useMemo(() => {
    const map = new Map<number, string>();
    for (const n of npcs) {
      map.set(
        n.id,
        `${n.name} ${n.role ?? ''} ${n.location ?? ''} ${n.faction ?? ''} ${n.description ?? ''}`.toLowerCase(),
      );
    }
    return map;
  }, [npcs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return npcs
      .filter((n) => {
        if (view === 'shared' && !n.isShared) return false;
        if (view === 'mine' && n.createdBy !== user?.id) return false;
        if (dispositionFilter && n.disposition !== dispositionFilter) return false;
        if (statusFilter && n.status !== statusFilter) return false;
        if (q && !(haystackById.get(n.id) ?? '').includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [npcs, haystackById, search, dispositionFilter, statusFilter, view, user?.id]);

  // Group by faction (or the "Sans faction" bucket)
  const grouped = useMemo(() => {
    const map = new Map<string, Npc[]>();
    for (const n of filtered) {
      const key = n.faction?.trim() || NO_FACTION;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(n);
    }
    // Sort factions alphabetically, "Sans faction" last
    return Array.from(map.entries()).sort(([a], [b]) => {
      if (a === NO_FACTION) return 1;
      if (b === NO_FACTION) return -1;
      return a.localeCompare(b);
    });
  }, [filtered]);

  // ---------- Collapsible faction sections ----------
  // Per-party, persisted — scan the faction heads, open the one you want.
  // Any active search/filter overrides the collapse: a result must never
  // hide inside a folded section.

  const collapsedKey = `dnd-inv-npc-factions-collapsed:${partyId ?? ''}`;
  const [collapsedFactions, setCollapsedFactions] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(collapsedKey) ?? '[]'));
    } catch {
      return new Set();
    }
  });
  // Route param change reuses the component instance — drop the previous
  // party's data (le squelette couvre l'échange : le registre d'un autre
  // groupe ne se rend jamais en décalé) puis reload the right set.
  useEffect(() => {
    if (!partyId) return;
    setNpcs([]);
    setGmaRes(null);
    try {
      setCollapsedFactions(
        new Set(
          JSON.parse(localStorage.getItem(`dnd-inv-npc-factions-collapsed:${partyId}`) ?? '[]'),
        ),
      );
    } catch {
      setCollapsedFactions(new Set());
    }
  }, [partyId]);

  const toggleFaction = (faction: string) => {
    setCollapsedFactions((prev) => {
      const next = new Set(prev);
      if (next.has(faction)) next.delete(faction);
      else next.add(faction);
      try {
        localStorage.setItem(collapsedKey, JSON.stringify([...next]));
      } catch {
        /* stockage indisponible — repli mémoire seule */
      }
      return next;
    });
  };

  const filtersActive = !!search.trim() || !!dispositionFilter || !!statusFilter || view !== 'all';

  // ---------- Mutations ----------

  const openCreate = () => {
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (npc: Npc) => {
    setEditing(npc);
    setShowModal(true);
  };

  const handleSaved = async () => {
    setShowModal(false);
    setEditing(null);
    await load();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/api/npcs/${deleting.id}`);
      setDeleting(null);
      await load();
      flash('success', t('pnj.name.supprime', { name: deleting.name }));
    } catch (err: any) {
      flash('error', err.response?.data?.error || t('pnj.erreur.de.suppression'));
    } finally {
      setDeleteBusy(false);
    }
  };

  // ---------- Render guards ----------

  // Squelette SEULEMENT au premier chargement (aucune donnée) : l'en-tête et
  // les filtres — état 100 % local — se posent immédiatement, les cartes
  // fantômes gardent la place du registre. Un rechargement (silencieux via
  // WS/reconnexion, ou après une écriture) ne fait jamais clignoter la page :
  // les données rendues restent en place.
  const initialLoading = loading && npcs.length === 0;
  // (chargement initial raté — non-membre, groupe inconnu : l'erreur porte le
  // message ; une revalidation silencieuse ratée garde les données rendues)
  if (error && npcs.length === 0) return <ErrorMsg message={error} />;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-2" data-tuto="pnj-liste">
        <div className="flex items-center gap-3">
          {!embedded && <span className="text-sm text-ink-400">{t('pnj.titre')}</span>}
        </div>
        <button type="button" onClick={openCreate} className="btn-primary text-sm">
          {t('pnj.ajouter.un.pnj')}
        </button>
      </div>

      {/* GM Assistant rail — « PNJ repérés » : absent when nothing to offer
          (the discarded management door keeps it alive when all are écartés) */}
      {(railEntities.length > 0 || discardedEntities.length > 0) && (
        <GmaRail
          railEntities={railEntities}
          discardedEntities={discardedEntities}
          railOpen={railOpen}
          setRailOpen={setRailOpen}
          gmaRes={gmaRes}
          partyId={partyId!}
          setSheetEntity={setSheetEntity}
          setShowDiscarded={setShowDiscarded}
        />
      )}

      {/* Filter bar */}
      <FilterBar
        search={search}
        setSearch={setSearch}
        dispositionFilter={dispositionFilter}
        setDispositionFilter={setDispositionFilter}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        view={view}
        setView={setView}
      />

      {/* Inline feedback */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-sm font-medium ${
            feedback.kind === 'success'
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-red-50 text-red-800 border border-red-200'
          }`}
          role="status"
        >
          {feedback.msg}
        </div>
      )}

      {/* NPC grid grouped by faction — ghost cards while the registry opens,
          then one register-rise for the whole grid (the container mounts once
          per skeleton→registre swap : taper dans les filtres ne rejoue jamais
          l'entrée, les sections restent montées) */}
      {initialLoading ? (
        <SkeletonRegion
          label={t('pnj.chargement.des.pnj')}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <SkeletonCard key={n} />
          ))}
        </SkeletonRegion>
      ) : filtered.length === 0 ? (
        <div className="card p-4">
          <EmptyState
            icon={<Glyph name="masks" />}
            title={npcs.length === 0 ? t('pnj.aucun') : t('pnj.aucun.resultat')}
            hint={
              npcs.length === 0 ? t('pnj.ajoutez.vos.rencontres') : t('pnj.modifiez.vos.filtres')
            }
          />
        </div>
      ) : (
        <FactionSections
          grouped={grouped}
          collapsedFactions={collapsedFactions}
          filtersActive={filtersActive}
          toggleFaction={toggleFaction}
          partyId={partyId!}
          gmaByNpcId={gmaByNpcId}
          isGM={isGM}
          openEdit={openEdit}
          setDeleting={setDeleting}
          setOriginEntity={setOriginEntity}
          setDetailNpc={setDetailNpc}
        />
      )}

      {/* Create / edit modal */}
      <NpcFormModal
        open={showModal}
        onClose={() => {
          setShowModal(false);
          setEditing(null);
        }}
        partyId={partyId!}
        npc={editing}
        isGM={isGM}
        // Les drapeaux de partage restent au créateur (et au MD)
        canManageSharing={isGM || editing === null || editing.createdBy === user?.id}
        onSaved={handleSaved}
        onError={(msg) => flash('error', msg)}
      />

      {/* Delete confirmation modal */}
      {deleting && (
        <DeleteConfirmModal
          deleting={deleting}
          deleteBusy={deleteBusy}
          setDeleting={setDeleting}
          confirmDelete={confirmDelete}
        />
      )}

      {/* GM Assistant — entity actions (bottom card on mobile, from the ＋ row) */}
      {sheetEntity && (
        <GmaEntitySheetModal
          entity={sheetEntity}
          suggestion={suggestionFor(sheetEntity)}
          partyId={partyId!}
          busy={busyEntityId === sheetEntity.id}
          onImport={async () => {
            if (await importEntity(sheetEntity)) setSheetEntity(null);
          }}
          onLinkSuggestion={(npc) => {
            setLinkingEntity(sheetEntity);
            setLinkTarget(npc);
            setSheetEntity(null);
          }}
          onPickOther={() => {
            setLinkingEntity(sheetEntity);
            setPicking(sheetEntity);
            setSheetEntity(null);
          }}
          onDiscard={() => discardEntity(sheetEntity)}
          onClose={() => setSheetEntity(null)}
        />
      )}

      {/* GM Assistant — discarded entities management (restore) */}
      {showDiscarded && (
        <GmaDiscardedModal
          entities={discardedEntities}
          busyEntityId={busyEntityId}
          onRestore={restoreEntity}
          onClose={() => setShowDiscarded(false)}
        />
      )}

      {/* GM Assistant — link confirm (append proposal) */}
      {linkingEntity && linkTarget && (
        <GmaLinkConfirmModal
          entity={linkingEntity}
          npc={linkTarget}
          mayAppend={!!linkingEntity.description && canEditNpc(linkTarget)}
          reconcileWith={(gmaByNpcId.get(linkTarget.id) ?? []).filter(
            (e) => e.id !== linkingEntity.id,
          )}
          busy={busyEntityId === linkingEntity.id}
          onLink={(append) => linkEntity(linkingEntity, linkTarget, append)}
          onClose={() => {
            setLinkingEntity(null);
            setLinkTarget(null);
          }}
        />
      )}

      {/* GM Assistant — NPC picker (« ce n'est pas lui ? ») */}
      {picking && (
        <GmaNpcPickerModal
          entity={picking}
          npcs={[...npcs].sort((a, b) => a.name.localeCompare(b.name, 'fr'))}
          linkedBy={gmaByNpcId}
          onPick={(npc) => {
            setLinkTarget(npc);
            setPicking(null);
          }}
          onClose={() => {
            setPicking(null);
            setLinkingEntity(null);
          }}
        />
      )}

      {/* GM Assistant — origin sheet (badge tap) */}
      {originEntity?.linkedNpc && originNpc && (
        <GmaOriginModal
          entity={originEntity}
          campaignTitle={gmaRes?.campaignTitle ?? ''}
          npc={originNpc}
          siblings={originSiblings}
          busy={busyEntityId === originEntity.id}
          mayEdit={canEditNpc(originNpc)}
          mayUnlink={
            isGM ||
            originEntity.linkedNpc.linkedByUserId === user?.id ||
            originNpc.createdBy === user?.id
          }
          onPull={(append) => pullEntity(originEntity, append)}
          onUnlink={() => unlinkEntity(originEntity)}
          onSwitchSibling={(sibling) => setOriginEntity(sibling)}
          onClose={() => setOriginEntity(null)}
        />
      )}

      {/* NPC detail (bottom card) — from the card's « Lire la suite ».
          Rendered HERE, page-level: Modal isn't portaled, and a Modal born
          inside article.card would sit in its backdrop-blur containing block. */}
      {detailNpc && (
        <NpcDetailModal
          npc={detailNpc}
          gma={gmaByNpcId.get(detailNpc.id) ?? []}
          partyId={partyId!}
          onClose={() => setDetailNpc(null)}
        />
      )}
    </div>
  );
}
