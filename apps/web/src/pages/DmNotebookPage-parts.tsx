/*
 * Carnet du MD — onglets extraits de DmNotebookPage.tsx (déplacement
 * verbatim) : Calendrier (vue semaine partagée + comptes à rebours) et
 * Quêtes (registre à cycle de vie + modale de formulaire). L'onglet Notes
 * reste dans la page ; la logique pure partagée vit dans
 * DmNotebookPage-lib.ts.
 */

import type {
  CampaignCountdown,
  CreateDmQuestPayload,
  DmQuest,
  DmQuestStatus,
  PatchDmQuestPayload,
} from '@table-sync/shared';
import { DM_QUEST_STATUSES } from '@table-sync/shared';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { renderMarkdown } from '../components/markdown';
import { ConfirmButton, EmptyState, Modal } from '../components/ui';
import { appLocale } from '../i18n';
import WeekCalendar from './character/WeekCalendar';
import { parseSqliteDate, toRoman } from '../utils';
import { Glyph } from '../components/Glyph';
import { QUEST_STATUS_DOT, TabProps, questTier } from './DmNotebookPage-lib';

// ---------- Onglet Calendrier : la vue semaine partagée + les échéances ----------

/** Rebuild #159 : le carnet MD vit sur le MÊME composant semaine que la
 *  fiche (journal de table, zone MD par jour, correction libre, saison à côté
 *  de la tête de semaine) ; au-dessus restent les comptes à rebours — les
 *  lignes à points de conduite, inchangées. La grande figure Cinzel et le
 *  registre « Jours passés » partent : la vue semaine couvre la retouche. */
export function CalendarTab({ campaign, partyId, reload, onError }: TabProps) {
  const { t } = useTranslation();
  const [showCountdownForm, setShowCountdownForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newTarget, setNewTarget] = useState('');

  const countdowns = campaign.countdowns;
  const state = campaign.state;

  async function createCountdown(e: React.FormEvent) {
    e.preventDefault();
    const label = newLabel.trim();
    const target = Number(newTarget);
    if (!label || !Number.isInteger(target) || target < 1) return;
    try {
      await api.post(`/api/parties/${partyId}/campaign/countdowns`, {
        label,
        targetDay: target,
      });
      setShowCountdownForm(false);
      setNewLabel('');
      setNewTarget('');
      await reload(true);
    } catch {
      onError(t('carnet.rebours.err'));
    }
  }

  async function saveCountdown(id: number, label: string, targetDay: number) {
    try {
      await api.patch(`/api/campaign-countdowns/${id}`, { label, targetDay });
      await reload(true);
    } catch {
      onError(t('carnet.rebours.err'));
    }
  }

  async function removeCountdown(id: number) {
    try {
      await api.delete(`/api/campaign-countdowns/${id}`);
      await reload(true);
    } catch {
      onError(t('carnet.rebours.err'));
    }
  }

  return (
    <div className="space-y-5">
      <WeekCalendar
        partyId={Number(partyId)}
        charId={null}
        isGM
        onError={onError}
        onNotice={() => {
          /* le carnet n'a pas de toast : la méta d'horloge de la tête annonce */
        }}
      />

      {/* Comptes à rebours — lignes d'annexe à points de conduite */}
      <article className="card p-5 sm:p-6">
        <h2 className="section-title">{t('carnet.rebours.titre')}</h2>
        {countdowns.length === 0 && !showCountdownForm ? (
          <p className="mt-2 text-sm text-ink-400">{t('carnet.rebours.vide')}</p>
        ) : (
          <ul className="mt-2 list-none">
            {countdowns.map((c) => (
              <CountdownRow
                key={c.id}
                countdown={c}
                day={state.day}
                onSave={(label, target) => saveCountdown(c.id, label, target)}
                onDelete={() => removeCountdown(c.id)}
              />
            ))}
          </ul>
        )}
        {showCountdownForm ? (
          <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={createCountdown}>
            <label className="sr-only" htmlFor="rebours-label">
              {t('carnet.rebours.label')}
            </label>
            <input
              id="rebours-label"
              className="input max-w-xs flex-1"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder={t('carnet.rebours.label.placeholder')}
            />
            <label className="sr-only" htmlFor="rebours-target">
              {t('carnet.rebours.cible')}
            </label>
            <input
              id="rebours-target"
              className="input w-24 font-mono"
              type="number"
              min={1}
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder={t('carnet.rebours.cible')}
            />
            <button type="submit" className="btn-primary px-3 py-1.5 text-sm">
              {t('carnet.rebours.creer')}
            </button>
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-sm text-ink-500"
              onClick={() => setShowCountdownForm(false)}
            >
              {t('carnet.rebours.annuler')}
            </button>
          </form>
        ) : (
          <div className="mt-3">
            <button
              type="button"
              className="btn-ghost text-sm text-ink-500"
              onClick={() => setShowCountdownForm(true)}
            >
              {t('carnet.rebours.ajouter')}
            </button>
          </div>
        )}
      </article>
    </div>
  );
}

/** Une ligne d'échéance : libellé · points de conduite · J−N (mono). */
function CountdownRow({
  countdown,
  day,
  onSave,
  onDelete,
}: {
  countdown: CampaignCountdown;
  day: number;
  onSave: (label: string, targetDay: number) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(countdown.label);
  const [target, setTarget] = useState(String(countdown.targetDay));

  useEffect(() => {
    setLabel(countdown.label);
    setTarget(String(countdown.targetDay));
  }, [countdown.label, countdown.targetDay]);

  const remaining = countdown.targetDay - day;

  if (editing) {
    return (
      <li className="flex flex-wrap items-center gap-2 py-2">
        <label className="sr-only" htmlFor={`rebours-edit-label-${countdown.id}`}>
          {t('carnet.rebours.label')}
        </label>
        <input
          id={`rebours-edit-label-${countdown.id}`}
          className="input max-w-xs flex-1"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <label className="sr-only" htmlFor={`rebours-edit-target-${countdown.id}`}>
          {t('carnet.rebours.cible')}
        </label>
        <input
          id={`rebours-edit-target-${countdown.id}`}
          className="input w-24 font-mono"
          type="number"
          min={1}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <button
          type="button"
          className="btn-primary px-3 py-1.5 text-sm"
          onClick={() => {
            const parsed = Number(target);
            if (label.trim() && Number.isInteger(parsed) && parsed >= 1) {
              onSave(label.trim(), parsed);
              setEditing(false);
            }
          }}
        >
          {t('common.save')}
        </button>
        <button
          type="button"
          className="btn-ghost px-3 py-1.5 text-sm text-ink-500"
          onClick={() => setEditing(false)}
        >
          {t('carnet.rebours.annuler')}
        </button>
      </li>
    );
  }

  return (
    <li className="flex items-baseline gap-2 border-b border-parchment-100 py-2 last:border-b-0">
      <span className="min-w-0 truncate text-sm font-medium text-ink-800">{countdown.label}</span>
      <span
        aria-hidden="true"
        className="mx-1 min-w-6 flex-1 border-b border-dotted border-parchment-300"
      />
      <span
        className={`shrink-0 font-mono text-sm font-semibold ${
          remaining === 0 ? 'text-ink-900' : remaining < 0 ? 'text-ink-400' : 'text-ink-800'
        }`}
      >
        {remaining > 0
          ? t('carnet.rebours.restant', { n: remaining })
          : remaining === 0
            ? t('carnet.rebours.aujourdhui')
            : t('carnet.rebours.depasse', { n: -remaining })}
      </span>
      <button
        type="button"
        className="shrink-0 p-1 text-ink-400 hover:text-blood-500"
        aria-label={t('carnet.rebours.modifier', { label: countdown.label })}
        onClick={() => setEditing(true)}
      >
        <Glyph name="edit" />
      </button>
      <ConfirmButton
        onConfirm={onDelete}
        className="rounded-full p-1 text-sm text-ink-400 transition-colors hover:text-red-700"
        armedClassName="bg-red-600 hover:brightness-90 text-white! px-2.5 py-1 font-semibold"
        title={t('carnet.rebours.supprimer', { label: countdown.label })}
        ariaLabel={t('carnet.rebours.supprimer', { label: countdown.label })}
        confirmChildren={t('carnet.supprimer')}
      >
        ×
      </ConfirmButton>
    </li>
  );
}

// ---------- Onglet Quêtes : le registre à cycle de vie ----------

export function QuestsTab({ campaign, partyId, reload, onError }: TabProps) {
  const { t } = useTranslation();
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<DmQuest | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const ordered = useMemo(
    () =>
      [...campaign.quests].sort(
        (a, b) =>
          questTier(a.status) - questTier(b.status) || a.sortOrder - b.sortOrder || a.id - b.id,
      ),
    [campaign.quests],
  );

  async function createQuest(payload: CreateDmQuestPayload) {
    try {
      await api.post(`/api/parties/${partyId}/dm-quests`, payload);
      await reload(true);
    } catch {
      onError(t('carnet.qu.err'));
    }
  }

  async function patchQuest(id: number, payload: PatchDmQuestPayload) {
    try {
      await api.patch(`/api/dm-quests/${id}`, payload);
      await reload(true);
    } catch {
      onError(t('carnet.qu.err'));
    }
  }

  async function removeQuest(id: number) {
    try {
      await api.delete(`/api/dm-quests/${id}`);
      await reload(true);
    } catch {
      onError(t('carnet.qu.err'));
    }
  }

  async function submitModal(payload: QuestModalPayload) {
    if (editing) {
      await patchQuest(editing.id, payload);
    } else {
      await createQuest({
        title: payload.title,
        body: payload.body ?? undefined,
        ...(payload.status ? { status: payload.status } : {}),
      });
    }
    setShowModal(false);
    setEditing(null);
  }

  return (
    <div>
      {ordered.length === 0 ? (
        /* Page vierge : chemin de création inline sous la double règle */
        <div className="py-6">
          <div className="card p-8">
            <EmptyState
              icon={<Glyph name="map" />}
              title={t('carnet.qu.vierge')}
              hint={t('carnet.qu.vierge.hint')}
            />
          </div>
          <form
            className="mt-4 flex items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const title = inlineTitle.trim();
              if (!title || busy) return;
              setBusy(true);
              await createQuest({ title });
              setInlineTitle('');
              setBusy(false);
            }}
          >
            <label className="sr-only" htmlFor="quete-inline">
              {t('carnet.qu.titre')}
            </label>
            <input
              id="quete-inline"
              className="input flex-1"
              value={inlineTitle}
              onChange={(e) => setInlineTitle(e.target.value)}
              placeholder={t('carnet.qu.chemin.placeholder')}
            />
            <button
              type="submit"
              className="btn-primary text-sm"
              disabled={busy || !inlineTitle.trim()}
            >
              {t('carnet.qu.creer')}
            </button>
          </form>
        </div>
      ) : (
        <>
          <ol className="list-none">
            {ordered.map((quest, i) => {
              const isLive = quest.status === 'active';
              const isCompact = questTier(quest.status) === 2;
              const isOpen = expanded === quest.id;
              const delay = `${Math.min(i + 1, 5) * 60}ms`;
              return (
                <li
                  key={quest.id}
                  className="register-rise border-b border-parchment-200"
                  style={{ animationDelay: delay }}
                >
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : quest.id)}
                    className={`-mx-3 block w-full rounded-lg px-3 text-left transition-colors hover:bg-parchment-100/70 ${
                      isLive ? 'py-5' : isCompact ? 'py-3' : 'py-4'
                    }`}
                    aria-expanded={isOpen}
                  >
                    <span className="flex items-start gap-4">
                      <span
                        aria-hidden="true"
                        className={`w-10 shrink-0 text-right font-display ${
                          isLive
                            ? 'pt-1 text-2xl text-blood-500'
                            : isCompact
                              ? 'pt-0.5 text-base text-ink-300'
                              : 'pt-0.5 text-lg text-ink-400'
                        }`}
                      >
                        {toRoman(i + 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate font-display leading-tight ${
                            isLive
                              ? 'text-2xl font-bold'
                              : isCompact
                                ? 'text-base font-semibold'
                                : 'text-lg font-semibold'
                          }`}
                        >
                          {quest.title}
                        </span>
                        <span className="mt-0.5 block text-sm text-ink-400">
                          <span
                            aria-hidden="true"
                            className={`mr-1.5 inline-block h-2 w-2 rounded-full ${QUEST_STATUS_DOT[quest.status]}`}
                          />{' '}
                          {t(`carnet.qu.status.${quest.status}`)}
                          {isCompact &&
                            ` · ${parseSqliteDate(quest.updatedAt).toLocaleDateString(appLocale())}`}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`chevron shrink-0 pt-1 text-xs text-ink-300 ${isOpen ? 'is-open' : 'is-closed'}`}
                      >
                        ▼
                      </span>
                    </span>
                  </button>
                  {isOpen && (
                    <div className="space-y-3 pb-5 pl-14">
                      {quest.body && quest.body.trim() !== '' ? (
                        <div
                          className="prose-sm max-w-none text-sm text-ink-600"
                          // Note de dépendances (ex-suppression Biome) : renderMarkdown escapes <, > and & before injecting its own trusted tags — no user HTML reaches the DOM.
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(quest.body) }}
                        />
                      ) : (
                        <p className="text-sm italic text-ink-400">{t('carnet.qu.sans.notes')}</p>
                      )}
                      <fieldset className="flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0">
                        <legend className="sr-only">{t('carnet.qu.statut')}</legend>
                        {DM_QUEST_STATUSES.map((s) => (
                          <button
                            type="button"
                            key={s}
                            aria-pressed={quest.status === s}
                            onClick={() => patchQuest(quest.id, { status: s })}
                            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                              quest.status === s
                                ? 'bg-night-800 text-night-50'
                                : 'bg-parchment-100 text-ink-500 hover:bg-parchment-200'
                            }`}
                          >
                            {t(`carnet.qu.status.${s}`)}
                          </button>
                        ))}
                      </fieldset>
                      <div className="flex items-center gap-3 pt-1">
                        <button
                          type="button"
                          className="rounded-lg px-2 py-1 text-xs text-ink-600 hover:bg-parchment-100"
                          onClick={() => {
                            setEditing(quest);
                            setShowModal(true);
                          }}
                        >
                          <Glyph name="edit" /> {t('carnet.qu.modifier')}
                        </button>
                        <ConfirmButton
                          onConfirm={() => removeQuest(quest.id)}
                          className="text-xs text-ink-400 hover:text-red-700"
                          armedClassName="font-semibold text-red-700"
                          title={t('carnet.qu.supprimer', { title: quest.title })}
                          ariaLabel={t('carnet.qu.supprimer', { title: quest.title })}
                          confirmChildren={t('carnet.qu.confirmer')}
                        >
                          {t('carnet.supprimer')}
                        </ConfirmButton>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="flex items-center justify-center pt-6">
            <button
              type="button"
              className="btn-ghost text-ink-500"
              onClick={() => {
                setEditing(null);
                setShowModal(true);
              }}
            >
              {t('carnet.qu.nouvelle')}
            </button>
          </div>
        </>
      )}

      <QuestFormModal
        open={showModal}
        onClose={() => {
          setShowModal(false);
          setEditing(null);
        }}
        quest={editing}
        onSubmit={submitModal}
      />
    </div>
  );
}

type QuestModalPayload = { title: string; body: string | null; status?: DmQuestStatus };

function QuestFormModal({
  open,
  onClose,
  quest,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  quest: DmQuest | null;
  onSubmit: (payload: QuestModalPayload) => Promise<void>;
}) {
  const { t } = useTranslation();
  const isEdit = quest !== null;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<DmQuestStatus>('preparation');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (quest) {
      setTitle(quest.title);
      setBody(quest.body ?? '');
      setStatus(quest.status);
    } else {
      setTitle('');
      setBody('');
      setStatus('preparation');
    }
    setSaving(false);
  }, [open, quest]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onSubmit({
        title: trimmed,
        body: body.trim() || null,
        ...(isEdit ? { status } : {}),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? t('carnet.qu.modifier.titre') : t('carnet.qu.nouvelle')}
    >
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="label" htmlFor="quete-titre">
            {t('carnet.qu.titre')}
          </label>
          <input
            id="quete-titre"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
          />
        </div>
        <div>
          <label className="label" htmlFor="quete-corps">
            {t('carnet.qu.corps')}
          </label>
          <textarea
            id="quete-corps"
            className="input min-h-[140px] resize-y font-mono text-sm"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t('carnet.qu.corps.placeholder')}
          />
          <span className="mt-1 block text-xs text-ink-400">
            {t('notes.gras.italique.code.titre.liste.gt')}
          </span>
        </div>
        {isEdit && (
          <div>
            <label className="label" htmlFor="quete-statut">
              {t('carnet.qu.statut')}
            </label>
            <select
              id="quete-statut"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value as DmQuestStatus)}
            >
              {DM_QUEST_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`carnet.qu.status.${s}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="btn-primary w-full disabled:opacity-50"
        >
          {saving ? '…' : isEdit ? t('common.save') : t('carnet.qu.creer')}
        </button>
      </form>
    </Modal>
  );
}
