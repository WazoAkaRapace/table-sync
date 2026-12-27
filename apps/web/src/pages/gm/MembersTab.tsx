// Extrait de GmDashboardPage.tsx — gate modularity R1 : le monolithe ne
// regrandit jamais. Onglet « Joueurs » du pupitre du MD.

import type { BannedPartyUser, CharacterSummary, PartyMember } from '@table-sync/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Modal } from '../../components/ui';
import { appLocale } from '../../i18n';
import { parseSqliteDate } from '../../utils';

/** SQLite datetime ("2026-05-21 15:30:00") → « mai 2026 » (register's since-format). */
function sinceLabel(sqliteDate: string): string {
  const d = parseSqliteDate(sqliteDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(appLocale(), { month: 'short', year: 'numeric' });
}

type PendingAction =
  | { kind: 'remove'; member: PartyMember }
  | { kind: 'ban'; member: PartyMember }
  | { kind: 'unban'; user: BannedPartyUser };

type Translate = (key: string, opts?: Record<string, unknown>) => string;

function actionCopy(
  p: PendingAction,
  t: Translate,
): {
  title: string;
  body: string;
  cta: string;
  danger: boolean;
} {
  if (p.kind === 'remove') {
    const name = p.member.displayName;
    return {
      title: t('md.retirer.name.title', { name: name }),
      body: t('md.retirer.name.body', { name: name }),
      cta: t('md.retirer'),
      danger: false,
    };
  }
  if (p.kind === 'ban') {
    const name = p.member.displayName;
    return {
      title: t('md.bannir.name.title', { name: name }),
      body: t('md.bannir.name.body', { name: name }),
      cta: t('md.bannir'),
      danger: true,
    };
  }
  const name = p.user.displayName;
  return {
    title: t('md.debannir.name.title', { name: name }),
    body: t('md.debannir.name.body'),
    cta: t('md.debannir'),
    danger: false,
  };
}

export function MembersTab({
  members,
  banned,
  characters,
  partyId,
  onReload,
}: {
  members: PartyMember[];
  banned: BannedPartyUser[];
  characters: CharacterSummary[];
  partyId: string;
  onReload: (silent?: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const charCountByOwner = new Map<number, number>();
  for (const c of characters) {
    charCountByOwner.set(c.ownerId, (charCountByOwner.get(c.ownerId) ?? 0) + 1);
  }

  async function confirmAction() {
    if (!pending) return;
    setBusy(true);
    setActionError('');
    try {
      if (pending.kind === 'remove') {
        await api.delete(`/api/parties/${partyId}/members/${pending.member.userId}`);
      } else if (pending.kind === 'ban') {
        await api.post(`/api/parties/${partyId}/bans`, { userId: pending.member.userId });
      } else {
        await api.delete(`/api/parties/${partyId}/bans/${pending.user.userId}`);
      }
      setPending(null);
      await onReload(true);
    } catch (err: any) {
      if (err.response?.status === 404) {
        // Race: someone left (or was banned) between load and confirm.
        setPending(null);
        await onReload(true);
      } else {
        setActionError(t('md.action.impossible.verifie.la.connexion'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-400">{t('md.retirer.libere.le.siege.le.code')}</p>
      <div className="card divide-y divide-parchment-100">
        {members.map((m) => (
          <div key={m.userId} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 max-w-full truncate font-medium text-ink-800">
                  {m.displayName}
                </span>
                <span className="min-w-0 max-w-full truncate text-xs text-ink-400">
                  @{m.username}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    m.role === 'gm' ? 'bg-blood-600 text-white' : 'bg-parchment-200 text-ink-700'
                  }`}
                >
                  {m.role === 'gm' ? t('role.md') : t('role.joueur')}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-ink-400">
                {t('party.compteurs.personnage', { count: charCountByOwner.get(m.userId) ?? 0 })} ·{' '}
                {t('md.a.la.table.depuis', { since: sinceLabel(m.joinedAt) })}
              </p>
            </div>
            {m.role === 'player' && (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  className="rounded px-3 py-2.5 text-xs font-medium text-ink-400 transition-colors hover:bg-parchment-100 hover:text-blood-500"
                  onClick={() => {
                    setActionError('');
                    setPending({ kind: 'remove', member: m });
                  }}
                  aria-label={t('md.retirer.m.displayname.de.la.table', {
                    m_displayName: m.displayName,
                  })}
                >
                  {t('md.retirer')}
                </button>
                <button
                  type="button"
                  className="rounded px-3 py-2.5 text-xs font-medium text-ink-400 transition-colors hover:bg-parchment-100 hover:text-red-700"
                  onClick={() => {
                    setActionError('');
                    setPending({ kind: 'ban', member: m });
                  }}
                  aria-label={t('md.bannir.m.displayname.de.ce.groupe', {
                    m_displayName: m.displayName,
                  })}
                >
                  {t('md.bannir')}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {banned.length > 0 && (
        <div>
          <h3 className="section-title">
            {t('md.bannis')}{' '}
            <span className="text-sm font-normal text-ink-400">({banned.length})</span>
          </h3>
          <div className="card divide-y divide-parchment-100">
            {banned.map((u) => (
              <div key={u.userId} className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 max-w-full truncate font-medium text-ink-600">
                      {u.displayName}
                    </span>
                    <span className="min-w-0 max-w-full truncate text-xs text-ink-400">
                      @{u.username}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-400">
                    {t('md.banni.depuis', { since: sinceLabel(u.bannedAt) })}
                  </p>
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded px-3 py-2.5 text-xs font-medium text-ink-700 transition-colors hover:bg-parchment-100 hover:text-blood-500"
                  onClick={() => {
                    setActionError('');
                    setPending({ kind: 'unban', user: u });
                  }}
                  aria-label={t('md.debannir.u.displayname', { u_displayName: u.displayName })}
                >
                  {t('md.debannir')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {pending && (
        <Modal
          open={!!pending}
          onClose={() => !busy && setPending(null)}
          title={actionCopy(pending, t).title}
        >
          <p className="mb-4 text-sm text-ink-500">{actionCopy(pending, t).body}</p>
          {actionError && <div className="mb-3 text-sm text-red-700">{actionError}</div>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPending(null)}
              disabled={busy}
              className="btn-secondary flex-1"
            >
              {t('md.annuler')}
            </button>
            <button
              type="button"
              onClick={confirmAction}
              disabled={busy}
              className={`btn-primary flex-1 ${actionCopy(pending, t).danger ? 'bg-red-600 hover:brightness-90' : ''}`}
            >
              {busy ? '…' : actionCopy(pending, t).cta}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
