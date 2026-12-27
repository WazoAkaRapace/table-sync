/*
 * LE CARNET DU MD — direction contract (brief confirmé 2026-09-03)
 * THESIS: chaque contenu parle son dialecte natif du monde — cartes triables
 * pour les notes, registre à cycle de vie pour les quêtes (jumelle du registre
 * des rencontres), grande mesure + points de conduite pour l'horloge ; refuse
 * le dashboard à widgets et le double volet.
 * OWN-WORLD: tête réglée (font-display centré + double règle), onglets maison,
 * le sang porte « maintenant + action primaire » uniquement : « +1 jour » au
 * Calendrier, ordinal de la quête courante ; tout le reste est encre.
 * STORY: le MD prépare (notes, quêtes) et vit le temps de la campagne (jour,
 * semaine, saison, météo, échéances) derrière une porte que les joueurs
 * ne voient pas ; la porte du groupe porte l'horloge en valeur de queue.
 * FIRST VIEWPORT: tête « Carnet du MD » + méta d'horloge sous la double règle,
 * onglets internes, panneau de l'onglet actif ; « +1 jour » unique porte sang.
 * FORM: page-outil à onglets internes (Notes · Quêtes · Calendrier · PNJ),
 * desktop ≥1024 d'abord, mobile dégradé (onglets défilants).
 * FINISH: unreviewed and undocumented is unfinished; this build ends with the
 * finish review, the verdict, and DESIGN.md
 */

import type { CampaignPayload, DmNote } from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '../api';
import { NoteGrid } from '../components/NoteGrid';
import {
  EmptyState,
  ErrorMsg,
  RegisterHead,
  SkeletonCard,
  SkeletonRegion,
  TabButton,
} from '../components/ui';
import { NoteEditorModal } from '../components/NoteEditorModal';
import { useResyncOnReconnect, useSyncEvent } from '../sync';
import NpcPage from './NpcPage';
import { Glyph } from '../components/Glyph';
import { TABS } from './DmNotebookPage-lib';
import type { NotebookTab, SetCampaign, TabProps } from './DmNotebookPage-lib';
import { CalendarTab, QuestsTab } from './DmNotebookPage-calendar-quests';

// ---------- La page ----------

export default function DmNotebookPage() {
  const { t } = useTranslation();
  const { partyId } = useParams<{ partyId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  // Onglet dérivé de l'URL (?tab=) — le bouton précédent du navigateur
  // revient à l'onglet d'avant, sans état local qui diverge.
  const tabParam = searchParams.get('tab') as NotebookTab | null;
  const tab: NotebookTab = tabParam && TABS.includes(tabParam) ? tabParam : 'notes';

  const [campaign, setCampaignState] = useState<CampaignPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; msg: string } | null>(null);

  const flash = useCallback((kind: 'success' | 'error', msg: string) => {
    setFeedback({ kind, msg });
    setTimeout(() => setFeedback(null), 2500);
  }, []);
  const onError = useCallback((msg: string) => flash('error', msg), [flash]);

  const load = useCallback(
    async (silent = false) => {
      if (!partyId) return;
      if (!silent) setLoading(true);
      try {
        const res = await api.get(`/api/parties/${partyId}/campaign`);
        setCampaignState(res.data.campaign);
        setError('');
        setForbidden(false);
      } catch (err: any) {
        if (err.response?.status === 403) {
          setForbidden(true);
        } else {
          setError(err.response?.data?.error || t('carnet.erreur.chargement'));
        }
      } finally {
        setLoading(false);
      }
    },
    [partyId, t],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Multi-appareils MD : l'autre écran du MD refait silence sur chaque écriture.
  // Les joueurs reçoivent l'événement mais n'ont ni porte ni écouteur.
  const currentPartyId = Number(partyId);
  // Rattrapage de reconnexion : page à état local — le carnet recharge
  // silencieusement (horloge, notes, quêtes) après un trou de connexion.
  useResyncOnReconnect(() => void load(true));

  useSyncEvent(
    (event) => {
      if (event.type === 'campaign:change' && event.partyId === currentPartyId) {
        load(true);
      }
    },
    [currentPartyId],
  );

  const setCampaign: SetCampaign = useCallback((updater) => {
    setCampaignState((prev) => (prev === null ? prev : updater(prev)));
  }, []);

  function switchTab(next: NotebookTab) {
    setSearchParams(next === 'notes' ? {} : { tab: next }, { replace: true });
  }

  if (loading)
    return (
      // Fantôme de l'onglet Notes (défaut) : la grille de cartes triables.
      <SkeletonRegion label={t('carnet.chargement')} className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((n) => (
          <SkeletonCard key={n} />
        ))}
      </SkeletonRegion>
    );
  if (forbidden) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-4 pt-10 text-center">
        <h1 className="font-display text-2xl font-bold">{t('carnet.reserve.md')}</h1>
        <p className="text-sm text-ink-400">{t('carnet.reserve.texte')}</p>
        <div>
          <Link to={`/party/${partyId}`} className="btn-secondary inline-block">
            {t('carnet.retour.groupe')}
          </Link>
        </div>
      </div>
    );
  }
  if (error || !campaign) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-3">
        <ErrorMsg message={error || t('carnet.erreur.chargement')} />
        <div className="text-center">
          <button type="button" className="btn-secondary" onClick={() => load()}>
            {t('carnet.reessayer')}
          </button>
        </div>
      </div>
    );
  }

  const activeQuests = campaign.quests.filter((q) => q.status === 'active').length;
  const tabProps = { campaign, partyId: partyId!, reload: load, onError, setCampaign };

  return (
    <div className="mx-auto w-full max-w-4xl">
      {/* Tête réglée — la grammaire des pages-outil. La méta est une région
       *  vivante : « +1 jour » et les changements de statut s'y annoncent. */}
      <RegisterHead
        title={t('carnet.titre')}
        announce
        meta={t('carnet.meta', {
          day: campaign.state.day,
          season: t(`carnet.cal.saison.${campaign.state.season}`),
          count: activeQuests,
        })}
      />

      {/* Onglets internes */}
      <nav
        className="mt-2 flex gap-1 overflow-x-auto no-scrollbar border-b border-parchment-200"
        aria-label={t('carnet.onglets')}
      >
        <TabButton active={tab === 'notes'} onClick={() => switchTab('notes')}>
          {t('carnet.tab.notes', { count: campaign.notes.length })}
        </TabButton>
        <TabButton active={tab === 'quests'} onClick={() => switchTab('quests')}>
          {t('carnet.tab.quetes', { count: campaign.quests.length })}
        </TabButton>
        <TabButton active={tab === 'calendar'} onClick={() => switchTab('calendar')}>
          {t('carnet.tab.calendrier')}
        </TabButton>
        <TabButton active={tab === 'npcs'} onClick={() => switchTab('npcs')}>
          {t('carnet.tab.pnj')}
        </TabButton>
      </nav>

      {feedback && (
        <div
          className={`mt-4 rounded-xl px-4 py-2.5 text-sm font-medium ${
            feedback.kind === 'success'
              ? 'border border-green-200 bg-green-50 text-green-800'
              : 'border border-red-200 bg-red-50 text-red-800'
          }`}
          role="status"
        >
          {feedback.msg}
        </div>
      )}

      {/* Un mouvement par changement d'onglet, jamais au rafraîchissement des données */}
      <div key={tab} className="sheet-tab-swap mt-5">
        {tab === 'notes' && <NotesTab {...tabProps} />}
        {tab === 'quests' && <QuestsTab {...tabProps} />}
        {tab === 'calendar' && <CalendarTab {...tabProps} />}
        {tab === 'npcs' && <NpcPage embedded />}
      </div>
    </div>
  );
}

// ---------- Onglet Notes : cartes triables, la grammaire des notes de fiche ----------

function NotesTab({ campaign, partyId, reload, onError, setCampaign }: TabProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<DmNote | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const notes = campaign.notes;
  const q = search.trim().toLowerCase();
  const filtered = q
    ? notes.filter((n) => `${n.title} ${n.content ?? ''}`.toLowerCase().includes(q))
    : notes;

  function openCreate() {
    setEditing(null);
    setTitle('');
    setContent('');
    setShowModal(true);
  }

  function openEdit(note: DmNote) {
    setEditing(note);
    setTitle(note.title);
    setContent(note.content ?? '');
    setShowModal(true);
  }

  async function save() {
    if (!title.trim()) {
      onError(t('notes.le.titre.est.requis'));
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/api/dm-notes/${editing.id}`, {
          title: title.trim(),
          content: content.trim() || null,
        });
      } else {
        await api.post(`/api/parties/${partyId}/dm-notes`, {
          title: title.trim(),
          content: content.trim() || undefined,
        });
      }
      setShowModal(false);
      await reload(true);
    } catch {
      onError(t('notes.erreur.lors.de.la.sauvegarde'));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: number) {
    try {
      await api.delete(`/api/dm-notes/${id}`);
      await reload(true);
    } catch {
      onError(t('notes.erreur.lors.de.la.suppression'));
    }
  }

  /** Drag-to-reorder: optimistic move, one PATCH per drop carrying the whole order. */
  async function reorder(nextIds: number[]) {
    const prev = campaign;
    const byId = new Map(notes.map((n) => [n.id, n]));
    const reordered = nextIds.map((id) => byId.get(id)).filter((n) => n !== undefined);
    setCampaign((c) => (c === null ? c : { ...c, notes: reordered }));
    try {
      await api.patch(`/api/parties/${partyId}/dm-notes/order`, { order: nextIds });
    } catch {
      setCampaign(() => prev);
      onError(t('notes.reorganisation.non.enregistree'));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          type="search"
          className="input max-w-xs flex-1"
          placeholder={t('carnet.nt.recherche')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t('carnet.nt.recherche')}
        />
        <button type="button" onClick={openCreate} className="btn-primary px-3 py-1.5 text-sm">
          {t('notes.ajouter')}
        </button>
      </div>

      {notes.length === 0 ? (
        <div className="card p-8">
          <EmptyState
            icon={<Glyph name="note" />}
            title={t('notes.aucune.note')}
            hint={t('carnet.nt.vierge.hint')}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-8">
          <EmptyState
            icon={<Glyph name="search" />}
            title={t('carnet.nt.aucun.resultat')}
            hint={t('carnet.nt.modifie.recherche')}
          />
        </div>
      ) : (
        <NoteGrid
          notes={filtered}
          onReorder={reorder}
          onEdit={openEdit}
          onRemove={remove}
          emptyTitle={t('notes.aucune.note')}
          emptyHint={t('carnet.nt.vierge.hint')}
          showHandle={q === '' && filtered.length > 1}
        />
      )}

      {/* Add/Edit modal */}
      <NoteEditorModal
        open={showModal}
        editing={editing !== null}
        onClose={() => setShowModal(false)}
        title={title}
        onTitleChange={setTitle}
        content={content}
        onContentChange={setContent}
        saving={saving}
        onSave={save}
        titlePlaceholder={t('carnet.nt.titre.placeholder')}
      />
    </div>
  );
}
