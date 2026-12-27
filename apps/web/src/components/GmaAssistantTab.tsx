/*
 * GM Assistant — l'onglet du MD (Table du MD). Trois états en cascade :
 * la clé du compte, la liaison groupe ↔ campagne (existante ou créée depuis
 * le groupe — l'unique écriture lourde, donc une modale qui liste exactement
 * ce qui partira chez GM Assistant), puis la vie de la liaison : rafraîchir
 * les séances, resynchroniser les personnages (lot upsert, suppression
 * uniquement explicite sur un orphelin), délier.
 */
import type {
  GmaAccountStatus,
  GmaCampaignSummary,
  GmaCharacterDiff,
  GmaLinkStatus,
  GmaSyncCharactersResult,
} from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { errMessage, InitModal, ScopeChip, SyncDiffBody } from './GmaAssistantTab-parts';
import { ConfirmButton, Modal } from './ui';

const GMA_APP_URL = 'https://gmassistant.app';

export function GmaAssistantTab({
  partyId,
  partyName,
  characters,
}: {
  partyId: string;
  partyName: string;
  /** Non-hidden sheet summaries — hidden (secret prep) never leaves the app. */
  characters: Array<{ id: number; name: string; ownerName: string | null; hidden: boolean }>;
}) {
  const { t } = useTranslation();
  const [account, setAccount] = useState<GmaAccountStatus | null>(null);
  const [link, setLink] = useState<GmaLinkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Key entry (first use, replacement, or re-entry after expiry).
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [keyValue, setKeyValue] = useState('');
  const [keyError, setKeyError] = useState('');
  // Campaign picker (link an existing one).
  const [pickerOpen, setPickerOpen] = useState(false);
  const [campaigns, setCampaigns] = useState<GmaCampaignSummary[] | null>(null);
  const [pickerError, setPickerError] = useState('');
  // Init (create FROM the group).
  const [initOpen, setInitOpen] = useState(false);
  // Resync diff.
  const [syncOpen, setSyncOpen] = useState(false);
  const [diff, setDiff] = useState<GmaSyncCharactersResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState('');
  const [createIds, setCreateIds] = useState<Set<number>>(new Set());
  const [applyResult, setApplyResult] = useState<GmaSyncCharactersResult | null>(null);
  // Chronique refresh feedback.
  const [refreshNote, setRefreshNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [accRes, linkRes] = await Promise.all([
        api.get('/api/gma/status'),
        api.get(`/api/parties/${partyId}/gma/link`),
      ]);
      setAccount(accRes.data);
      setLink(linkRes.data);
      setError('');
    } catch (err: any) {
      setError(errMessage(err, t));
    } finally {
      setLoading(false);
    }
  }, [partyId, t]);

  useEffect(() => {
    load();
  }, [load]);

  const visibleChars = characters.filter((c) => !c.hidden);

  async function saveKey() {
    if (!keyValue.trim()) {
      setKeyError(t('gma.colle.la.cle'));
      return;
    }
    setBusy(true);
    setKeyError('');
    try {
      await api.put('/api/gma/key', { apiKey: keyValue.trim() });
      setKeyValue('');
      setShowKeyForm(false);
      await load();
    } catch (err: any) {
      setKeyError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    setBusy(true);
    try {
      await api.delete('/api/gma/key');
      await load();
    } catch (err: any) {
      setError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  function openPicker() {
    setPickerOpen(true);
    setCampaigns(null);
    setPickerError('');
    api
      .get(`/api/parties/${partyId}/gma/campaigns`)
      .then((res: any) => setCampaigns(res.data.campaigns))
      .catch((err: any) => setPickerError(errMessage(err, t)));
  }

  async function linkCampaign(id: string) {
    setBusy(true);
    setPickerError('');
    try {
      await api.post(`/api/parties/${partyId}/gma/link`, { campaignId: id });
      setPickerOpen(false);
      await load();
    } catch (err: any) {
      setPickerError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function openSync() {
    setSyncOpen(true);
    setApplyResult(null);
    setDiffError('');
    setDiffLoading(true);
    try {
      const res = await api.post(`/api/parties/${partyId}/gma/characters/sync`, { dryRun: true });
      const d = res.data as GmaSyncCharactersResult;
      setDiff(d);
      setCreateIds(new Set(d.toCreate.map((c) => c.characterId)));
    } catch (err: any) {
      setDiffError(errMessage(err, t));
    } finally {
      setDiffLoading(false);
    }
  }

  async function applySync() {
    setBusy(true);
    setDiffError('');
    try {
      const res = await api.post(`/api/parties/${partyId}/gma/characters/sync`, {
        createCharacterIds: [...createIds],
      });
      setApplyResult(res.data);
      // Refresh the diff behind the results (convergence proof).
      const d = await api.post(`/api/parties/${partyId}/gma/characters/sync`, { dryRun: true });
      setDiff(d.data);
      setCreateIds(new Set((d.data as GmaCharacterDiff).toCreate.map((c) => c.characterId)));
    } catch (err: any) {
      setDiffError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function deleteOrphan(gmaPcId: string) {
    setDiffError('');
    try {
      await api.delete(`/api/parties/${partyId}/gma/characters/${gmaPcId}`);
      const d = await api.post(`/api/parties/${partyId}/gma/characters/sync`, { dryRun: true });
      setDiff(d.data);
    } catch (err: any) {
      setDiffError(errMessage(err, t));
    }
  }

  async function refreshSessions() {
    setBusy(true);
    setRefreshNote('');
    try {
      const res = await api.get(`/api/parties/${partyId}/gma/sessions`, { params: { refresh: 1 } });
      setRefreshNote(t('gma.seances.synchronisees', { count: res.data.sessions.length }));
    } catch (err: any) {
      setRefreshNote(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    setBusy(true);
    try {
      await api.delete(`/api/parties/${partyId}/gma/link`);
      await load();
    } catch (err: any) {
      setError(errMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="text-sm text-ink-400 animate-pulse">{t('gma.chargement')}</p>;
  if (error) return <div className="card p-4 text-sm text-red-700">{error}</div>;

  const keyed = !!account?.linked;
  const linked = !!link?.linked;
  const keyExpired = linked && !link?.accountOk;
  const pendingDiffCount = diff ? diff.toCreate.length + diff.toUpdate.length : 0;

  return (
    <div className="space-y-4">
      <h3 className="section-title">GM Assistant</h3>
      <p className="text-xs text-ink-400">
        {t('gma.intro.pre')}{' '}
        <a href={GMA_APP_URL} target="_blank" rel="noreferrer" className="underline">
          gmassistant.app
        </a>{' '}
        {t('gma.intro.post')}
      </p>

      {/* ---- Compte : la clé ---- */}
      <div className="card p-4 space-y-3">
        {keyed ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink-800">{account?.account?.email}</span>
            <ScopeChip scope={account?.account?.scope ?? null} />
            <span className="flex-1" />
            <button
              type="button"
              className="btn-ghost text-xs px-2.5 py-1"
              onClick={() => setShowKeyForm((v) => !v)}
              disabled={busy}
            >
              {t('gma.remplacer.la.cle')}
            </button>
            <button
              type="button"
              className="btn-ghost text-xs px-2.5 py-1 text-red-700"
              onClick={removeKey}
              disabled={busy}
            >
              {t('gma.oublier')}
            </button>
          </div>
        ) : (
          <p className="text-sm text-ink-500">{t('gma.cree.un.compte.sur.gmassistant.app')}</p>
        )}

        {(!keyed || showKeyForm) && (
          <div className="space-y-2">
            <label htmlFor="gma-key" className="label">
              {t('gma.cle.api.gm.assistant')}
            </label>
            <input
              id="gma-key"
              type="password"
              className="input font-mono"
              placeholder="gma_…"
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              autoComplete="off"
            />
            {keyError && <p className="text-xs text-red-700">{keyError}</p>}
            <button type="button" className="btn-primary" onClick={saveKey} disabled={busy}>
              {busy ? t('gma.verification') : t('gma.connecter')}
            </button>
          </div>
        )}
      </div>

      {/* ---- Liaison ---- */}
      {keyed && !linked && (
        <div className="card p-4 space-y-3">
          <h4 className="font-display text-base font-semibold text-ink-800">
            {t('gma.liaison.du.groupe', { partyName: partyName })}
          </h4>
          <p className="text-sm text-ink-500">{t('gma.deux.chemins.creer.une.campagne.toute')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" onClick={() => setInitOpen(true)}>
              {t('gma.creer.depuis.ce.groupe')}
            </button>
            <button type="button" className="btn-secondary" onClick={openPicker}>
              {t('gma.lier.une.campagne.existante')}
            </button>
          </div>
        </div>
      )}

      {keyed && linked && (
        <div className="card p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-lg font-semibold text-ink-900">
              {link?.campaign?.title}
            </span>
            <ScopeChip scope={account?.account?.scope ?? null} />
            <span className="flex-1" />
            <a
              href={GMA_APP_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-ink-400 underline"
            >
              {t('gma.ouvrir.sur.gmassistant.app')}
            </a>
          </div>

          {keyExpired && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
              {t('gma.cle.expiree.ou.oubliee.la.chronique')}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary text-sm"
              onClick={refreshSessions}
              disabled={busy}
            >
              {t('gma.rafraichir.les.seances')}
            </button>
            <button
              type="button"
              className="btn-secondary text-sm"
              onClick={openSync}
              disabled={busy || keyExpired}
            >
              ⇄ {t('gma.resynchroniser.les.personnages')}
              {pendingDiffCount > 0 && (
                <span className="ml-1.5 rounded-full bg-blood-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  {pendingDiffCount}
                </span>
              )}
            </button>
            <span className="flex-1" />
            <ConfirmButton
              onConfirm={unlink}
              confirmChildren={t('gma.delier.confirmer')}
              className="btn-ghost text-xs px-2.5 py-1 text-red-700"
            >
              {t('gma.delier.le.groupe')}
            </ConfirmButton>
          </div>
          {refreshNote && <p className="text-xs text-ink-500">{refreshNote}</p>}
          <p className="text-[11px] text-ink-400">{t('gma.delier.ne.supprime.rien.chez.gm')}</p>
        </div>
      )}

      {/* ---- Modales ---- */}
      {initOpen && (
        <InitModal
          partyId={partyId}
          partyName={partyName}
          characters={visibleChars}
          onClose={() => setInitOpen(false)}
          onDone={() => {
            setInitOpen(false);
            load();
          }}
        />
      )}

      {pickerOpen && (
        <Modal
          open
          onClose={() => !busy && setPickerOpen(false)}
          title={t('gma.lier.une.campagne.existante')}
        >
          {campaigns === null && !pickerError && (
            <p className="text-sm text-ink-400 animate-pulse">
              {t('gma.chargement.de.tes.campagnes')}
            </p>
          )}
          {pickerError && <p className="text-sm text-red-700">{pickerError}</p>}
          {campaigns !== null && campaigns.length === 0 && (
            <p className="text-sm text-ink-500">{t('gma.aucune.campagne.sur.ton.compte.gm')}</p>
          )}
          {campaigns !== null && campaigns.length > 0 && (
            <ul className="max-h-80 space-y-1 overflow-y-auto">
              {campaigns.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="w-full rounded-md px-3 py-2.5 text-left text-sm font-medium text-ink-800 transition-colors hover:bg-parchment-100"
                    onClick={() => linkCampaign(c.id)}
                    disabled={busy}
                  >
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {syncOpen && (
        <Modal
          open
          onClose={() => !busy && setSyncOpen(false)}
          title={t('gma.resynchroniser.les.personnages')}
        >
          {diffLoading && (
            <p className="text-sm text-ink-400 animate-pulse">{t('gma.comparaison')}</p>
          )}
          {diffError && <p className="mb-2 text-sm text-red-700">{diffError}</p>}
          {applyResult && (
            <div className="mb-3 rounded-md bg-parchment-100 px-3 py-2 text-xs text-ink-700">
              {applyResult.created.length > 0 &&
                `${t('gma.resultat.crees', { n: applyResult.created.length })} — `}
              {applyResult.updated.length > 0 &&
                `${t('gma.resultat.mis.a.jour', { n: applyResult.updated.length })} — `}
              {applyResult.failed.length > 0 ? (
                <span className="text-red-700">
                  {t('gma.resultat.echecs', { n: applyResult.failed.length })}{' '}
                  {applyResult.failed.map((f) => `${f.name} (${f.reason})`).join(' · ')}
                </span>
              ) : (
                t('gma.resultat.termine')
              )}
            </div>
          )}
          {diff && (
            <SyncDiffBody
              diff={diff}
              createIds={createIds}
              setCreateIds={setCreateIds}
              onDeleteOrphan={deleteOrphan}
            />
          )}

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => setSyncOpen(false)}
              disabled={busy}
            >
              {t('gma.fermer')}
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={applySync}
              disabled={
                busy ||
                !diff ||
                (diff.toCreate.filter((c) => createIds.has(c.characterId)).length === 0 &&
                  diff.toUpdate.length === 0)
              }
            >
              {busy ? t('gma.application') : t('gma.appliquer')}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-ink-400">{t('gma.le.lot.ne.supprime.jamais.rien')}</p>
        </Modal>
      )}
    </div>
  );
}
