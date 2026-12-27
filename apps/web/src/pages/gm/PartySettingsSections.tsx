// Extrait de GmDashboardPage.tsx — gate modularity R1 : le monolithe ne
// regrandit jamais. Réglages du groupe : renommage + dissolution.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Modal } from '../../components/ui';

/**
 * Renommer le groupe — PATCH /api/parties/:id { name }. Répond un 400 si le
 * nom est vide/blanc ; l'événement 'stats' du PATCH rattrape les autres pages
 * de groupe ouvertes. Pas de confirmation : réversible en re-renommant.
 */
export function RenamePartySection({
  partyId,
  name,
  onRenamed,
}: {
  partyId: string;
  name: string;
  onRenamed: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function rename() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === name || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.patch(`/api/parties/${partyId}`, { name: trimmed });
      onRenamed();
    } catch (err: any) {
      setError(err.response?.data?.error || t('md.renommage.impossible'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card p-4">
      <h3 className="section-title">{t('md.renommer.le.groupe')}</h3>
      <label htmlFor="gm-rename-party" className="label mt-3 block">
        {t('md.nom.du.groupe')}
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="gm-rename-party"
          className="input"
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              rename();
            }
          }}
          disabled={busy}
        />
        <button
          type="button"
          onClick={rename}
          disabled={busy || !draft.trim() || draft.trim() === name}
          className="btn-primary shrink-0 disabled:opacity-50"
        >
          {busy ? '…' : t('common.save')}
        </button>
      </div>
      {error && <div className="mt-2 text-sm text-red-700">{error}</div>}
    </div>
  );
}

/**
 * Dissoudre le groupe — the irreversible door. DELETE /api/parties/:id
 * cascades through everything party-scoped: membres, bannis, personnages
 * (fiches, sorts, traits, notes, inventaire, rangements), transactions,
 * PNJ, rencontres + combattants et objets personnalisés.
 * Type-the-name confirmation: this is the most destructive button in the app.
 */
export function DisbandPartySection({
  partyId,
  name,
  onDone,
}: {
  partyId: string;
  name: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const nameMatches =
    confirmName.trim().length > 0 && confirmName.trim().toLowerCase() === name.trim().toLowerCase();

  async function disband() {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/api/parties/${partyId}`);
      onDone();
    } catch {
      setError(t('md.dissolution.impossible'));
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-red-200 bg-red-50/60 p-4">
      <h3 className="section-title text-red-700">{t('md.zone.de.danger')}</h3>
      <p className="mt-1 text-xs text-ink-500">{t('md.dissoudre.name.supprime', { name: name })}</p>
      <button
        type="button"
        className="mt-3 rounded border border-red-300 px-3.5 py-1.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-600 hover:text-white"
        onClick={() => {
          setConfirmName('');
          setError('');
          setOpen(true);
        }}
      >
        {t('md.dissoudre.le.groupe')}
      </button>

      {open && (
        <Modal
          open={open}
          onClose={() => !busy && setOpen(false)}
          title={t('md.dissoudre.name', { name: name })}
        >
          <p className="mb-3 text-sm text-ink-500">{t('md.tout.le.contenu.du.groupe.sera')}</p>
          <label className="block">
            <span className="label">{t('md.tape.le.nom.du.groupe', { name: name })}</span>
            <input
              className="input"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={name}
              autoFocus
              disabled={busy}
            />
          </label>
          {error && <div className="mt-3 text-sm text-red-700">{error}</div>}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="btn-secondary flex-1"
            >
              {t('md.annuler')}
            </button>
            <button
              type="button"
              onClick={disband}
              disabled={busy || !nameMatches}
              className="btn-primary flex-1 bg-red-600 hover:brightness-90 disabled:opacity-50"
            >
              {busy ? t('md.dissolution') : t('md.dissoudre.definitivement')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
